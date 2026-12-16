using System;
using System.Collections.Generic;
using System.IO.Ports;
using System.Linq;
using System.Management;
using System.Text;
using System.Threading;

namespace YeffoPrintStation
{
    /// <summary>
    /// Reads a USB barcode scanner set to "USB serial" / "USB COM port" /
    /// "USB CDC" mode (a setup barcode in its manual), so scans reach only
    /// this app, even when VersaWorks or a browser is in front, and nothing
    /// is ever typed into another window. A scanner left in keyboard mode
    /// still works while this window is in front (MainForm).
    /// </summary>
    internal sealed class Scanner : IDisposable
    {
        private readonly Func<string> choice;          // "auto", "off" or "COM4"
        private readonly Dictionary<string, SerialPort> open = new Dictionary<string, SerialPort>();
        private readonly Dictionary<string, StringBuilder> buffers = new Dictionary<string, StringBuilder>();
        private readonly object gate = new object();
        private Timer watch;
        private Timer flush;

        /// <summary>One scan, on a worker thread.</summary>
        public event Action<string> Scanned;
        public event Action Changed;

        public string Status { get; private set; } = "No scanner";

        public Scanner(Func<string> choice) { this.choice = choice; }

        public void Start()
        {
            watch = new Timer(_ => Refresh(), null, 0, 5000);
            flush = new Timer(_ => FlushIdle(), null, 150, 150);
        }

        /// <summary>COM ports whose device name says USB (USB Serial Device, CDC, a scanner brand).</summary>
        public static List<(string port, string name)> UsbPorts()
        {
            var list = new List<(string, string)>();
            try
            {
                using (var q = new ManagementObjectSearcher("SELECT Name FROM Win32_PnPEntity WHERE Name LIKE '%(COM%'"))
                {
                    foreach (ManagementObject o in q.Get())
                    {
                        var name = Convert.ToString(o["Name"]) ?? "";
                        var i = name.LastIndexOf("(COM", StringComparison.Ordinal);
                        if (i < 0) continue;
                        var port = name.Substring(i + 1).TrimEnd(')');
                        list.Add((port, name));
                    }
                }
            }
            catch { }
            return list;
        }

        private void Refresh()
        {
            var want = (choice() ?? "auto").Trim();
            var targets = new List<string>();
            if (want.Equals("off", StringComparison.OrdinalIgnoreCase))
            {
            }
            else if (want.StartsWith("COM", StringComparison.OrdinalIgnoreCase))
            {
                targets.Add(want.ToUpperInvariant());
            }
            else
            {
                var bt = new[] { "bluetooth" };
                targets.AddRange(UsbPorts()
                    .Where(p => p.name.IndexOf("USB", StringComparison.OrdinalIgnoreCase) >= 0 || p.name.IndexOf("scan", StringComparison.OrdinalIgnoreCase) >= 0 || p.name.IndexOf("CDC", StringComparison.OrdinalIgnoreCase) >= 0)
                    .Where(p => !bt.Any(b => p.name.IndexOf(b, StringComparison.OrdinalIgnoreCase) >= 0))
                    .Select(p => p.port));
            }

            bool changed = false;
            lock (gate)
            {
                foreach (var gone in open.Keys.Where(k => !targets.Contains(k) || !open[k].IsOpen).ToList())
                {
                    try { open[gone].Close(); } catch { }
                    open.Remove(gone);
                    buffers.Remove(gone);
                    changed = true;
                }
                foreach (var name in targets.Where(t => !open.ContainsKey(t)))
                {
                    try
                    {
                        var sp = new SerialPort(name, 9600, Parity.None, 8, StopBits.One)
                        {
                            Encoding = Encoding.ASCII,
                            DtrEnable = true,
                            RtsEnable = true,
                            ReadTimeout = 500,
                        };
                        sp.DataReceived += (s, e) => Read(name, sp);
                        sp.Open();
                        open[name] = sp;
                        buffers[name] = new StringBuilder();
                        Log.Info($"Scanner connected on {name}.");
                        changed = true;
                    }
                    catch (Exception e)
                    {
                        // Another program has it, or it isn't a scanner. Try again later.
                        if (want.StartsWith("COM", StringComparison.OrdinalIgnoreCase))
                            Status = $"Can't open {name}: {e.Message}";
                    }
                }
                var next = want.Equals("off", StringComparison.OrdinalIgnoreCase) ? "Scanner off"
                    : open.Count > 0 ? "Scanner (USB, " + string.Join(", ", open.Keys) + ")"
                    : want.StartsWith("COM", StringComparison.OrdinalIgnoreCase) && Status.StartsWith("Can't") ? Status
                    : "No USB serial scanner (keyboard mode works with this window in front)";
                if (next != Status) { Status = next; changed = true; }
            }
            if (changed) Changed?.Invoke();
        }

        private readonly Dictionary<string, DateTime> lastByte = new Dictionary<string, DateTime>();

        private void Read(string name, SerialPort sp)
        {
            string text;
            try { text = sp.ReadExisting(); } catch { return; }
            var done = new List<string>();
            lock (gate)
            {
                if (!buffers.TryGetValue(name, out var buf)) return;
                foreach (var ch in text)
                {
                    if (ch == '\r' || ch == '\n')
                    {
                        if (buf.Length > 0) done.Add(buf.ToString());
                        buf.Clear();
                    }
                    else if (ch >= 32 && buf.Length < 200)
                    {
                        buf.Append(ch);
                    }
                }
                lastByte[name] = DateTime.UtcNow;
            }
            foreach (var code in done) Emit(code);
        }

        /// <summary>Scanners set to send no Enter: a pause of 150 ms ends the scan.</summary>
        private void FlushIdle()
        {
            var done = new List<string>();
            lock (gate)
            {
                foreach (var kv in buffers)
                {
                    if (kv.Value.Length > 0 && lastByte.TryGetValue(kv.Key, out var at) && (DateTime.UtcNow - at).TotalMilliseconds > 150)
                    {
                        done.Add(kv.Value.ToString());
                        kv.Value.Clear();
                    }
                }
            }
            foreach (var code in done) Emit(code);
        }

        private void Emit(string code)
        {
            code = code.Trim();
            if (code.Length == 0) return;
            try { Scanned?.Invoke(code); } catch (Exception e) { Log.Error("Scan failed: " + e.Message); }
        }

        public void Dispose()
        {
            watch?.Dispose();
            flush?.Dispose();
            lock (gate)
            {
                foreach (var sp in open.Values) try { sp.Close(); } catch { }
                open.Clear();
            }
        }
    }
}
