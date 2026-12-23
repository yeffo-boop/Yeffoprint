using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Printing;
using System.IO;
using System.Linq;

namespace YeffoPrintStation
{
    /// <summary>
    /// Label PDFs (SumatraPDF, silent), VersaWorks hot folders and 4x6
    /// packing slips (GDI+). Ported from station/YeffoPrint-Station.ps1 1.1.0.
    /// </summary>
    internal static class Printing
    {
        public static List<string> PrinterNames()
        {
            try { return PrinterSettings.InstalledPrinters.Cast<string>().ToList(); }
            catch { return new List<string>(); }
        }

        public static string DefaultPrinter()
        {
            try { return new PrinterSettings().PrinterName ?? ""; } catch { return ""; }
        }

        private static string Join(string folder, string child) => string.IsNullOrEmpty(folder) ? null : Path.Combine(folder, child);

        public static string FindSumatra()
        {
            var places = new[]
            {
                Join(App.Dir, @"SumatraPDF\SumatraPDF.exe"),
                Join(App.Dir, "SumatraPDF.exe"),
                Join(Environment.GetEnvironmentVariable("ProgramFiles"), @"SumatraPDF\SumatraPDF.exe"),
                Join(Environment.GetEnvironmentVariable("ProgramFiles(x86)"), @"SumatraPDF\SumatraPDF.exe"),
                Join(Environment.GetEnvironmentVariable("LOCALAPPDATA"), @"SumatraPDF\SumatraPDF.exe"),
            };
            foreach (var p in places)
                if (p != null && File.Exists(p)) return p;
            try
            {
                var dir = Path.Combine(App.Dir, "SumatraPDF");
                if (Directory.Exists(dir)) return Directory.GetFiles(dir, "SumatraPDF*.exe").FirstOrDefault();
            }
            catch { }
            return null;
        }

        public static void PdfToPrinter(string pdf, string printer)
        {
            var sumatra = FindSumatra() ?? throw new Exception("SumatraPDF isn't installed on the print computer. Run the install line again.");
            if (!PrinterNames().Contains(printer)) throw new Exception($"Printer '{printer}' isn't on this computer.");
            var psi = new ProcessStartInfo(sumatra, $"-print-to \"{printer}\" -print-settings \"fit\" -silent -exit-when-done \"{pdf}\"")
            {
                UseShellExecute = false,
                CreateNoWindow = true,
                WindowStyle = ProcessWindowStyle.Hidden,
            };
            using (var p = Process.Start(psi))
            {
                if (!p.WaitForExit(60000))
                {
                    try { p.Kill(); } catch { }
                    throw new Exception("SumatraPDF took too long to print.");
                }
            }
        }

        /// <summary>Copies the PDF in as .part, then renames it, so VersaWorks only ever sees the finished file.</summary>
        public static string ToHotFolder(string pdf, string folder, string fileName)
        {
            if (!Directory.Exists(folder)) throw new Exception($"Hot folder '{folder}' isn't on this computer.");
            var name = string.Concat((fileName ?? "sheet").Select(ch => "\\/:*?\"<>|".IndexOf(ch) >= 0 || ch < 32 ? '-' : ch));
            if (!name.EndsWith(".pdf", StringComparison.OrdinalIgnoreCase)) name += ".pdf";
            var stem = Path.GetFileNameWithoutExtension(name);
            var dest = Path.Combine(folder, name);
            for (int n = 2; File.Exists(dest); n++) dest = Path.Combine(folder, $"{stem}-{n}.pdf");
            var part = dest + ".part";
            File.Copy(pdf, part, true);
            File.Move(part, dest);
            return dest;
        }

        /* ---------- Packing slips ---------- */

        private static Font SlipFont(string style)
        {
            switch (style)
            {
                case "brand": return new Font("Segoe UI", 13f, FontStyle.Bold);
                case "kicker": return new Font("Segoe UI", 8f, FontStyle.Regular);
                case "label": return new Font("Segoe UI", 8.5f, FontStyle.Bold);
                case "item": return new Font("Segoe UI", 10.5f, FontStyle.Bold);
                case "variant": return new Font("Segoe UI", 9f, FontStyle.Bold);
                case "field-label": return new Font("Segoe UI", 9f, FontStyle.Bold);
                case "field-value": return new Font("Segoe UI", 9f, FontStyle.Regular);
                case "bold": return new Font("Segoe UI", 9.5f, FontStyle.Bold);
                case "footer": return new Font("Segoe UI", 7.5f, FontStyle.Italic);
                default: return new Font("Segoe UI", 9.5f, FontStyle.Regular);
            }
        }

        /// <summary>
        /// Draws the site's slip lines at 4x6. Page 1 starts with
        /// its code as a QR code ("P1188", or "P1188R1" for a remake) so scanning the slip opens the box
        /// on the Pack screen.
        /// </summary>
        public static void PackingSlip(List<Dictionary<string, object>> lines, string printer, string barcode, List<string> qr)
        {
            if (!PrinterNames().Contains(printer)) throw new Exception($"Printer '{printer}' isn't on this computer.");
            using (var doc = new PrintDocument())
            {
                doc.PrinterSettings.PrinterName = printer;
                doc.DocumentName = "YeffoPrint packing slip";
                doc.DefaultPageSettings.PaperSize = new PaperSize("4x6 Packing Slip", 400, 600);
                doc.DefaultPageSettings.Margins = new Margins(18, 18, 18, 18);
                doc.DefaultPageSettings.Landscape = false;
                doc.PrintController = new StandardPrintController();

                int next = 0;
                bool first = true;
                doc.PrintPage += (sender, e) =>
                {
                    var g = e.Graphics;
                    var b = e.MarginBounds;
                    float y = b.Top;
                    const float gap = 3f, indentUnit = 14f, labelCol = 78f;

                    if (first && barcode != "")
                    {
                        y = qr.Count > 0 ? DrawQr(g, qr, barcode, b.Right, y) : DrawBarcode(g, barcode, b.Right, y);
                        first = false;
                    }

                    while (next < lines.Count)
                    {
                        var line = lines[next];
                        var style = line.Str("style");
                        if (style == "rule")
                        {
                            y += 5;
                            using (var pen = new Pen(Color.Black, 1)) g.DrawLine(pen, b.Left, y, b.Right, y);
                            y += 7;
                            next++;
                            continue;
                        }
                        if (style == "space") { y += 6; next++; continue; }

                        float x = b.Left + line.Int("indent") * indentUnit;
                        float w = b.Right - x;
                        if (style == "field")
                        {
                            using (var lf = SlipFont("field-label"))
                            using (var vf = SlipFont("field-value"))
                            {
                                float vx = x + labelCol;
                                var lt = line.Str("text") + ":";
                                var value = line.Str("value");
                                float lh = g.MeasureString(lt, lf, (int)labelCol).Height;
                                float vh = g.MeasureString(value, vf, (int)(b.Right - vx)).Height;
                                float h = Math.Max(lh, vh) + gap;
                                if (y + h > b.Bottom) break;
                                g.DrawString(lt, lf, Brushes.Black, new RectangleF(x, y, labelCol, 1000));
                                g.DrawString(value, vf, Brushes.Black, new RectangleF(vx, y, b.Right - vx, 1000));
                                y += h;
                            }
                            next++;
                            continue;
                        }
                        using (var font = SlipFont(style))
                        {
                            var text = line.Str("text");
                            var right = line.Str("right");
                            float h;
                            if (right != "")
                            {
                                using (var far = new StringFormat { Alignment = StringAlignment.Far })
                                {
                                    float lh = g.MeasureString(text, font, (int)(w * 0.68)).Height;
                                    float rh = g.MeasureString(right, font, (int)w, far).Height;
                                    h = Math.Max(lh, rh) + gap;
                                    if (y + h > b.Bottom) break;
                                    g.DrawString(text, font, Brushes.Black, new RectangleF(x, y, w * 0.68f, 1000));
                                    g.DrawString(right, font, Brushes.Black, new RectangleF(x, y, w, 1000), far);
                                }
                            }
                            else
                            {
                                h = g.MeasureString(text, font, (int)w).Height + gap;
                                if (y + h > b.Bottom) break;
                                g.DrawString(text, font, Brushes.Black, new RectangleF(x, y, w, 1000));
                            }
                            y += h;
                        }
                        next++;
                    }
                    e.HasMorePages = next < lines.Count;
                };
                doc.Print();
            }
        }

        /// <summary>
        /// The slip's QR code at the top right with its text beside it. The
        /// site sends the squares as rows of 1 and 0, and each one is a whole
        /// number of printer dots (about 0.025") so a thermal printer prints
        /// it crisp. Returns the y below it, in the page's 1/100" units.
        /// </summary>
        private static float DrawQr(Graphics g, List<string> qr, string text, float right, float top)
        {
            float dpi = Math.Max(96f, g.DpiX);
            int dots = Math.Max(1, (int)(dpi * 0.52 / qr.Count));
            float module = dots * 100f / dpi;            // in 1/100"
            float size = qr.Count * module;              // up to 0.52"
            float left = right - size;
            var state = g.Save();
            g.SmoothingMode = SmoothingMode.None;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            for (int row = 0; row < qr.Count; row++)
                for (int x = 0; x < qr[row].Length; x++)
                {
                    if (qr[row][x] != '1') continue;
                    int from = x;
                    while (x + 1 < qr[row].Length && qr[row][x + 1] == '1') x++;
                    g.FillRectangle(Brushes.Black, left + from * module, top + row * module, (x + 1 - from) * module, module);
                }
            g.Restore(state);
            using (var f = new Font("Segoe UI", 7f))
            using (var far = new StringFormat { Alignment = StringAlignment.Far, LineAlignment = StringAlignment.Center })
                g.DrawString(text, f, Brushes.Black, new RectangleF(left - 160, top, 150, size), far);
            return top + CodeHeight;
        }

        /// <summary>Room the slip's code takes at the top, in 1/100" (class-packing-slip-lines.php PAGE_HEIGHT counts on it).</summary>
        private const float CodeHeight = 56f;

        /// <summary>
        /// The same as a Code 128 barcode, for a slip that came without squares: in whole printer dots per
        /// module (about 0.015" each) so a thermal printer prints crisp bars.
        /// Returns the y below it, in the page's 1/100" units.
        /// </summary>
        private static float DrawBarcode(Graphics g, string text, float right, float top)
        {
            var (bars, modules) = Code128.Encode(text);
            float dpi = Math.Max(96f, g.DpiX);
            int dots = Math.Max(1, (int)Math.Round(dpi * 0.015));
            float module = dots * 100f / dpi;            // in 1/100"
            float quiet = 10 * module;
            float width = modules * module;
            float height = 40f;                          // 0.4"
            float left = right - width - quiet;
            var state = g.Save();
            g.SmoothingMode = SmoothingMode.None;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            foreach (var (x, w) in bars)
                g.FillRectangle(Brushes.Black, left + x * module, top, w * module, height);
            g.Restore(state);
            using (var f = new Font("Segoe UI", 7f))
            using (var c = new StringFormat { Alignment = StringAlignment.Center })
                g.DrawString(text, f, Brushes.Black, new RectangleF(left, top + height + 1, width, 14), c);
            return top + CodeHeight;
        }
    }
}
