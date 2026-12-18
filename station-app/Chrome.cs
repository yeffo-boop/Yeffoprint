using System;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Windows.Forms;

namespace YeffoPrintStation
{
    /// <summary>
    /// Station 3.0 look (owner 2026-12-18: "theme the pack station a bit to
    /// match with my logo, make it look like a real app"): the logo's CMYK
    /// stripes and wordmark at the top of the side rail, icon + label rail
    /// items, and a status bar along the bottom of the window.
    /// </summary>
    internal sealed class BrandMark : Control
    {
        public BrandMark()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            Height = 58;
            Dock = DockStyle.Top;
            BackColor = Theme.Nav;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
            // Three rounded stripes like the site logo: cyan, magenta, yellow.
            var colors = new[] { Theme.Cyan, Theme.Magenta, Theme.Yellow };
            for (int i = 0; i < colors.Length; i++)
            {
                using (var path = Rounded(new RectangleF(4 + i * 8, 10, 7, 30), 3.5f))
                using (var b = new SolidBrush(colors[i]))
                    g.FillPath(b, path);
            }
            using (var bold = Theme.F(13f, FontStyle.Bold))
            using (var reg = Theme.F(13f))
            using (var text = new SolidBrush(Theme.Text))
            using (var muted = new SolidBrush(Theme.Muted))
            {
                var x = 38f;
                g.DrawString("Yeffo", bold, text, x, 9);
                var w = g.MeasureString("Yeffo", bold).Width - 5;
                g.DrawString("Design", reg, text, x + w, 9);
                g.DrawString("STATION " + App.Version, Theme.SmallBold, muted, x + 1, 32);
            }
        }

        internal static GraphicsPath Rounded(RectangleF r, float radius)
        {
            var d = radius * 2;
            var p = new GraphicsPath();
            p.AddArc(r.X, r.Y, d, d, 180, 90);
            p.AddArc(r.Right - d, r.Y, d, d, 270, 90);
            p.AddArc(r.Right - d, r.Bottom - d, d, d, 0, 90);
            p.AddArc(r.X, r.Bottom - d, d, d, 90, 90);
            p.CloseFigure();
            return p;
        }
    }

    /// <summary>One side rail entry: a Segoe MDL2 icon and its name, magenta bar when on.</summary>
    internal sealed class NavItem : Control
    {
        private static readonly Font IconFont = MakeIconFont();
        private bool on;
        private bool hover;

        public string Glyph { get; }

        public NavItem(string glyph, string text)
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            Glyph = glyph;
            Text = text;
            Width = 186;
            Height = 42;
            Margin = new Padding(0, 0, 0, 4);
            Cursor = Cursors.Hand;
            BackColor = Theme.Nav;
        }

        public bool On
        {
            get => on;
            set { on = value; Invalidate(); }
        }

        protected override void OnMouseEnter(EventArgs e) { hover = true; Invalidate(); base.OnMouseEnter(e); }
        protected override void OnMouseLeave(EventArgs e) { hover = false; Invalidate(); base.OnMouseLeave(e); }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
            g.Clear(Theme.Nav);
            if (on || hover)
            {
                using (var path = BrandMark.Rounded(new RectangleF(0, 0, Width - 1, Height - 1), 9))
                using (var b = new SolidBrush(on ? Theme.NavOn : Theme.NavHover))
                    g.FillPath(b, path);
            }
            if (on)
            {
                using (var path = BrandMark.Rounded(new RectangleF(0, 10, 3, Height - 20), 1.5f))
                using (var b = new SolidBrush(Theme.Magenta))
                    g.FillPath(b, path);
            }
            var fore = on ? Theme.Text : Theme.Muted;
            if (IconFont != null)
                TextRenderer.DrawText(g, Glyph, IconFont, new Rectangle(12, 0, 24, Height), on ? Theme.Magenta : fore, TextFormatFlags.VerticalCenter | TextFormatFlags.HorizontalCenter | TextFormatFlags.NoPadding);
            using (var f = on ? Theme.F(10.5f, FontStyle.Bold) : Theme.F(10.5f))
                TextRenderer.DrawText(g, Text, f, new Rectangle(46, 0, Width - 50, Height), fore, TextFormatFlags.VerticalCenter | TextFormatFlags.Left | TextFormatFlags.EndEllipsis);
        }

        private static Font MakeIconFont()
        {
            // Windows 10 has Segoe MDL2 Assets, Windows 11 also Segoe Fluent Icons; same code points.
            foreach (var name in new[] { "Segoe Fluent Icons", "Segoe MDL2 Assets" })
            {
                try
                {
                    var f = new Font(name, 12f);
                    if (f.Name == name) return f;
                    f.Dispose();
                }
                catch { }
            }
            return null;
        }
    }

    /// <summary>The strip along the bottom: scanner, printers, VersaWorks and the site, each with a dot.</summary>
    internal sealed class StatusStripBar : Control
    {
        private (string text, bool ok)[] items = new (string, bool)[0];

        public StatusStripBar()
        {
            SetStyle(ControlStyles.AllPaintingInWmPaint | ControlStyles.OptimizedDoubleBuffer | ControlStyles.UserPaint | ControlStyles.ResizeRedraw, true);
            Dock = DockStyle.Bottom;
            Height = 30;
            BackColor = Theme.Nav;
        }

        public void Set((string text, bool ok)[] next)
        {
            items = next;
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Theme.Nav);
            using (var line = new Pen(Theme.Line))
                g.DrawLine(line, 0, 0, Width, 0);
            var x = 16;
            foreach (var (text, ok) in items)
            {
                using (var b = new SolidBrush(ok ? Theme.Green : Theme.Magenta))
                    g.FillEllipse(b, x, Height / 2 - 4, 8, 8);
                x += 14;
                var size = TextRenderer.MeasureText(g, text, Theme.Small, new Size(int.MaxValue, Height), TextFormatFlags.NoPadding);
                TextRenderer.DrawText(g, text, Theme.Small, new Rectangle(x, 0, size.Width + 4, Height), ok ? Theme.Muted : Theme.Text, TextFormatFlags.VerticalCenter | TextFormatFlags.NoPadding);
                x += size.Width + 26;
                if (x > Width) break;
            }
        }
    }
}
