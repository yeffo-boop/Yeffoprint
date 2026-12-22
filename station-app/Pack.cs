using System;
using System.Collections.Generic;
using System.Linq;
using System.Text.RegularExpressions;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace YeffoPrintStation
{
    internal enum ShipState { None, Checking, Quoting, Countdown, Stopped, Buying, Printing, Printed, Held, Failed }

    /// <summary>
    /// Scan-to-pack on the station (same box and rules as the dashboard's
    /// Orders › Pack, next/pack.js and class-admin-pack-controller.php).
    /// Scan the packing slip ("P1188") to open the box, then each print run
    /// panel header ("P1188:WHITEG") ticks that order's labels on that
    /// material; tap the rest. When a material takes several panels or
    /// sheets, each reads "P1188:WHITEG:2/3" and the labels tick only once
    /// every one of them is scanned (Jeff, 2026-12-20: one scan ticked all
    /// the sheets, so a missed one went unnoticed). When everything is checked it asks the site
    /// for the label it would buy, counts down 8 seconds (Esc or any scan
    /// stops it), buys it and prints it on the label printer.
    /// All methods run on the UI thread.
    /// </summary>
    internal sealed class Pack
    {
        public const int CountdownSeconds = 8;

        private readonly Site site;
        private readonly Station station;
        private readonly Timer countdown = new Timer { Interval = 1000 };

        public Dictionary<string, object> Box;                  // GET admin/next/pack/{id}
        public readonly HashSet<string> Checked = new HashSet<string>();
        public readonly Dictionary<string, string> How = new Dictionary<string, string>();   // line id -> "SCANNED" / "TAPPED"
        public readonly HashSet<string> Scanned = new HashSet<string>();                      // numbered sheets seen: "1188:WHITEG:2/3"
        public string LastScan = "";
        public string LastScanNote = "";
        public string Warning = "";
        public ShipState Ship = ShipState.None;
        public string ShipMessage = "";
        public string ShipReason = "";
        public Dictionary<string, object> Rate;                 // the quote's rate
        public string Tracking = "";
        public int SecondsLeft;
        public List<Dictionary<string, object>> PackedToday = new List<Dictionary<string, object>>();
        private bool saving;

        public event Action Changed;

        public Pack(Site site, Station station)
        {
            this.site = site;
            this.station = station;
            countdown.Tick += (s, e) => CountdownTick();
            station.LabelPrinted += id => Ui(() =>
            {
                if (Box != null && Box.Int("id") == id && (Ship == ShipState.Printing || Ship == ShipState.Buying))
                {
                    Ship = ShipState.Printed;
                    ShipMessage = "Label printed. Scan the next packing slip any time.";
                    Beep(true);
                    _ = LoadToday();
                    Changed?.Invoke();
                }
            });
            station.LabelFailed += (id, why) => Ui(() =>
            {
                if (Box != null && Box.Int("id") == id && (Ship == ShipState.Printing || Ship == ShipState.Buying))
                {
                    Ship = ShipState.Failed;
                    ShipMessage = "The label was bought but didn't print: " + why + " Fix the printer, then press Print label again.";
                    ShipReason = "has_label";
                    Beep(false);
                    Changed?.Invoke();
                }
            });
        }

        private static Control uiOwner;
        public static void SetUi(Control c) => uiOwner = c;
        private static void Ui(Action a)
        {
            if (uiOwner != null && uiOwner.IsHandleCreated && uiOwner.InvokeRequired) uiOwner.BeginInvoke(a);
            else a();
        }

        public static void Beep(bool ok)
        {
            try { if (ok) System.Media.SystemSounds.Asterisk.Play(); else System.Media.SystemSounds.Hand.Play(); } catch { }
        }

        public List<Dictionary<string, object>> Lines => Box?.List("lines") ?? new List<Dictionary<string, object>>();

        public bool AllChecked => Box != null && Lines.Count > 0 && Lines.All(l => Checked.Contains(l.Str("id")));

        public bool InProgress => Box != null && !Box.Bool("done") && Checked.Count > 0;

        /// <summary>"P1188:WHITEG" (sheet header), "P1188:WHITEG:2/3" (sheet 2 of 3), "P1188R1:WHITEG" (a remake's header), "P1188" (packing slip), "P1188R1" (a remake's slip), "YP-1188", "1188" or "1188-R1".</summary>
        public static (int id, string remake, string tag, int k, int n)? Parse(string raw)
        {
            var text = (raw ?? "").Trim().ToUpperInvariant();
            var m = Regex.Match(text, @"^P(\d+)(R\d+)?(?::([A-Z0-9]+))?(?::(\d{1,4})/(\d{1,4}))?$");
            if (m.Success)
            {
                int k = m.Groups[4].Success ? int.Parse(m.Groups[4].Value) : 1;
                int n = m.Groups[5].Success ? int.Parse(m.Groups[5].Value) : 1;
                if (k < 1 || k > n) { k = 1; n = 1; }
                return (int.Parse(m.Groups[1].Value), m.Groups[2].Value, m.Groups[3].Value, k, n);
            }
            m = Regex.Match(text, @"^(?:YP-?)?#?(\d+)(?:-?(R\d+))?$");
            if (m.Success) return (int.Parse(m.Groups[1].Value), m.Groups[2].Value, "", 1, 1);
            return null;
        }

        private static string SetPrefix(int id, string remake, string tag) => id + remake + ":" + tag + ":";

        /// <summary>Sheet numbers still to scan in a set of n.</summary>
        private List<int> Missing(string prefix, int n)
        {
            var left = new List<int>();
            for (int i = 1; i <= n; i++) if (!Scanned.Contains(prefix + i + "/" + n)) left.Add(i);
            return left;
        }

        /// <summary>"1 OF 3 SHEETS" for a label line whose material is part way scanned, else "".</summary>
        public string SheetProgress(Dictionary<string, object> line)
        {
            var prefix = SetPrefix(line.Int("order_id"), line.Str("remake"), line.Str("tag"));
            string best = "";
            foreach (var code in Scanned)
            {
                if (!code.StartsWith(prefix)) continue;
                var parts = code.Substring(prefix.Length).Split('/');
                if (parts.Length != 2 || !int.TryParse(parts[1], out var n) || parts[0].Contains(":")) continue;
                best = $"{n - Missing(prefix, n).Count} OF {n} SHEETS";
            }
            return best;
        }

        /// <summary>The box's address on the site: "1188", or "1188-R1" for a remake's own box.</summary>
        public string BoxPath => Box == null ? "" : (Box.Str("path") != "" ? Box.Str("path") : Box.Int("id").ToString());

        private static string PathOf(int id, string remake) => remake == "" ? id.ToString() : id + "-" + remake;

        private bool InBox(int id, string remake) => Box != null && Box.List("orders").Any(o => o.Int("id") == id && o.Str("remake") == remake);

        private string OrderName(int id)
        {
            var o = Box?.List("orders").FirstOrDefault(x => x.Int("id") == id);
            return o == null ? "#" + id : $"#{o.Str("number")} ({o.Str("customer")})";
        }

        public async Task Scan(string code)
        {
            LastScan = code;
            Warning = "";

            // Any scan during the countdown stops it (in case something was missed).
            if (Ship == ShipState.Countdown)
            {
                StopCountdown("Stopped. Press Buy label when it's ready, or scan to keep checking.");
                Beep(false);
                return;
            }

            var p = Parse(code);
            if (p == null)
            {
                LastScanNote = "That isn't a YeffoPrint barcode.";
                Warning = $"\"{code}\" isn't a packing slip or print sheet barcode.";
                Beep(false);
                Changed?.Invoke();
                return;
            }
            var (id, remake, tag, k, n) = p.Value;

            if (!InBox(id, remake))
            {
                if ((tag != "" || n > 1) && InProgress)
                {
                    // A panel from another order while this box is half done.
                    string who = "#" + id;
                    try
                    {
                        var other = await site.Get("admin/next/pack/" + PathOf(id, remake));
                        who = $"#{other.Str("number")} ({other.Str("customer")})";
                    }
                    catch { }
                    LastScanNote = "Not this order.";
                    Warning = $"That panel is {who}, not this order. Put it back on its own pile.";
                    Beep(false);
                    Changed?.Invoke();
                    return;
                }
                if (!await Open(id, remake)) return;
            }

            if (n > 1)
            {
                // Sheet k of n: noted; the material ticks once all n are in.
                var prefix = SetPrefix(id, remake, tag);
                var again = !Scanned.Add(prefix + k + "/" + n);
                var left = Missing(prefix, n);
                var material = tag == "" ? "labels" : tag;
                if (left.Count > 0)
                {
                    LastScanNote = $"Sheet {k} of {n} ({material}){(again ? " was already scanned" : "")}. Still to scan: {string.Join(", ", left)}.";
                    if (again) Warning = $"Sheet {k} of {n} was already scanned. Still to scan: sheet{(left.Count == 1 ? "" : "s")} {string.Join(", ", left)}.";
                    Beep(!again);
                    await Save();
                    return;
                }
                var hits = Lines.Where(l => l.Str("kind") == "label" && l.Int("order_id") == id && l.Str("remake") == remake && (tag == "" || l.Str("tag") == tag)).ToList();
                if (hits.Count == 0)
                {
                    LastScanNote = "No labels on that material.";
                    Warning = $"{OrderName(id)} has no labels on {tag}. Check the panel.";
                    Beep(false);
                    await Save();
                    return;
                }
                foreach (var l in hits) Mark(l.Str("id"), "SCANNED");
                LastScanNote = $"Sheet {k} of {n}: all {n} {(tag == "" ? "" : hits[0].Str("material") + " ")}sheets scanned, {hits.Count} label {(hits.Count == 1 ? "row" : "rows")} checked.";
            }
            else if (tag == "")
            {
                // The packing slip itself.
                var slip = Lines.FirstOrDefault(l => l.Str("kind") == "slip" && l.Str("remake") == remake);
                if (slip != null) Mark(slip.Str("id"), "SCANNED");
                LastScanNote = remake == "" ? "Packing slip. Now scan each panel header."
                    : slip != null ? "Remake packing slip. Now scan each panel header."
                    : "Remake. Scan each panel header or tap the lines.";
            }
            else
            {
                var hits = Lines.Where(l => l.Str("kind") == "label" && l.Int("order_id") == id && l.Str("remake") == remake && l.Str("tag") == tag).ToList();
                if (hits.Count == 0)
                {
                    LastScanNote = "No labels on that material.";
                    Warning = $"{OrderName(id)} has no labels on {tag}. Check the panel.";
                    Beep(false);
                    Changed?.Invoke();
                    return;
                }
                foreach (var l in hits) Mark(l.Str("id"), "SCANNED");
                var material = hits[0].Str("material");
                LastScanNote = $"Panel header, {material}: {hits.Count} label {(hits.Count == 1 ? "row" : "rows")} checked.";
            }
            Beep(true);
            await Save();
        }

        private void Mark(string lineId, string how)
        {
            Checked.Add(lineId);
            How[lineId] = how;
        }

        public async Task Toggle(string lineId)
        {
            if (Box == null || Ship == ShipState.Buying || Ship == ShipState.Printing || Ship == ShipState.Printed) return;
            if (Ship == ShipState.Countdown) StopCountdown("Stopped. Press Buy label when it's ready.");
            if (Checked.Contains(lineId)) { Checked.Remove(lineId); How.Remove(lineId); }
            else Mark(lineId, "TAPPED");
            await Save();
        }

        /// <summary>Opens a box (the order and its paid add-ons), or a remake's own box.</summary>
        public async Task<bool> Open(int id, string remake = "")
        {
            StopCountdown(null);
            try
            {
                var box = await site.Get("admin/next/pack/" + PathOf(id, remake));
                Box = box;
                Checked.Clear();
                How.Clear();
                foreach (var c in box.Strings("checked")) { Checked.Add(c); How[c] = "CHECKED"; }
                Scanned.Clear();
                foreach (var c in box.Strings("scanned")) Scanned.Add(c);
                Ship = ShipState.None;
                ShipMessage = "";
                ShipReason = "";
                Rate = null;
                Tracking = "";
                Warning = "";
                if (box.Bool("done"))
                {
                    // Opened again after it was packed: show where the label stands.
                    _ = Quote(auto: false);
                }
                Changed?.Invoke();
                return true;
            }
            catch (Exception e)
            {
                Warning = e.Message;
                Beep(false);
                Changed?.Invoke();
                return false;
            }
        }

        public void Close()
        {
            StopCountdown(null);
            Box = null;
            Checked.Clear();
            How.Clear();
            Scanned.Clear();
            Ship = ShipState.None;
            Warning = "";
            LastScanNote = "";
            Changed?.Invoke();
        }

        private async Task Save(bool? done = null, string shortNote = "")
        {
            if (Box == null) return;
            var finished = done ?? AllChecked;
            var wasDone = Box.Bool("done");
            Changed?.Invoke();
            if (saving) await Task.Delay(300);
            saving = true;
            try
            {
                var res = await site.Post("admin/next/pack/" + BoxPath, new Dictionary<string, object>
                {
                    ["checked"] = Checked.ToList(),
                    ["scanned"] = Scanned.ToList(),
                    ["done"] = finished,
                    ["short"] = shortNote,
                });
                if (res.Int("id") == Box.Int("id") && res.Str("remake") == Box.Str("remake")) Box = res;
            }
            catch (Exception e)
            {
                Warning = "Couldn't save: " + e.Message;
                Beep(false);
                Changed?.Invoke();
                return;
            }
            finally { saving = false; }

            if (finished && !wasDone)
            {
                _ = LoadToday();
                if (shortNote != "")
                {
                    Ship = ShipState.Held;
                    ShipReason = "short";
                    ShipMessage = "Packed short and noted on the order. Buy the label on the Ship screen once it's sorted.";
                }
                else
                {
                    await Quote(auto: true);
                }
            }
            else if (!finished && Ship != ShipState.None && Ship != ShipState.Printed)
            {
                StopCountdown(null);
                Ship = ShipState.None;
            }
            Changed?.Invoke();
        }

        public Task PackShort(string note) => Save(true, string.IsNullOrWhiteSpace(note) ? "missing items" : note.Trim());

        /// <summary>Asks the site which label it would buy. auto: start the countdown when it's allowed.</summary>
        public async Task Quote(bool auto)
        {
            if (Box == null) return;
            Ship = ShipState.Quoting;
            ShipMessage = "Checking the address and postage…";
            Changed?.Invoke();
            try
            {
                var q = await site.Get("admin/next/pack/" + BoxPath + "/ship", timeoutSeconds: 90);
                Rate = q.Get("rate") as Dictionary<string, object>;
                ShipReason = q.Str("reason");
                Tracking = q.Str("tracking");
                if (q.Bool("ok") && Rate != null)
                {
                    ShipMessage = "";
                    if (auto)
                    {
                        Ship = ShipState.Countdown;
                        SecondsLeft = CountdownSeconds;
                        countdown.Start();
                    }
                    else
                    {
                        Ship = ShipState.Stopped;
                        ShipMessage = "Ready to buy.";
                    }
                }
                else
                {
                    Ship = ShipState.Held;
                    ShipMessage = q.Str("message");
                    if (ShipReason == "has_label") ShipMessage = "Already has a label (tracking " + Tracking + ").";
                    if (auto && ShipReason != "off") Beep(false);
                }
            }
            catch (Exception e)
            {
                Ship = ShipState.Held;
                ShipReason = "error";
                ShipMessage = e.Message;
            }
            Changed?.Invoke();
        }

        private void CountdownTick()
        {
            SecondsLeft--;
            if (SecondsLeft <= 0)
            {
                countdown.Stop();
                _ = Buy(false);
            }
            Changed?.Invoke();
        }

        public void StopCountdown(string message)
        {
            countdown.Stop();
            if (Ship == ShipState.Countdown && message != null)
            {
                Ship = ShipState.Stopped;
                ShipMessage = message;
                Changed?.Invoke();
            }
        }

        /// <summary>Buys the quoted label and prints it. confirm: staff accepted an over-limit price.</summary>
        public async Task Buy(bool confirm)
        {
            if (Box == null || Rate == null) return;
            if (Ship == ShipState.Buying || Ship == ShipState.Printing) return;
            countdown.Stop();
            Ship = ShipState.Buying;
            ShipMessage = "Buying the label…";
            Changed?.Invoke();
            try
            {
                var res = await site.Post("admin/next/pack/" + BoxPath + "/ship", new Dictionary<string, object>
                {
                    ["rate_id"] = Rate.Str("id"),
                    ["confirm"] = confirm,
                }, timeoutSeconds: 90);
                var label = res.Obj("label");
                Tracking = label.Str("tracking_number");
                Ship = ShipState.Printing;
                ShipMessage = $"Label bought: {label.Str("carrier")}, ${label.Num("amount"):0.00}. Printing…";
                Log.Info($"Auto-bought label for order {Box.Str("number")}: {label.Str("carrier")} ${label.Num("amount"):0.00}, tracking {Tracking}.");
                Changed?.Invoke();
                await station.CheckNow();
            }
            catch (SiteException e) when (e.Code == "yeffoprint_autoship_quote")
            {
                await Quote(auto: false);
                ShipMessage = "The price expired, here it is again. Press Buy label.";
            }
            catch (Exception e)
            {
                Ship = ShipState.Held;
                ShipReason = "error";
                ShipMessage = "Couldn't buy the label: " + e.Message;
                Beep(false);
            }
            Changed?.Invoke();
        }

        public async Task Reprint()
        {
            if (Box == null) return;
            try
            {
                await site.Post("admin/next/pack/" + BoxPath + "/ship", new Dictionary<string, object> { ["reprint"] = true });
                Ship = ShipState.Printing;
                ShipMessage = "Printing the label again…";
                Changed?.Invoke();
                await station.CheckNow();
            }
            catch (Exception e)
            {
                ShipMessage = e.Message;
            }
            Changed?.Invoke();
        }

        public async Task LoadToday()
        {
            try
            {
                var d = await site.Get("admin/next/pack");
                PackedToday = d.List("packed");
                Changed?.Invoke();
            }
            catch { }
        }
    }
}
