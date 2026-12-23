using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;

namespace YeffoPrintStation
{
    /// <summary>
    /// The print queue loop: every 5 seconds it asks the site for jobs and
    /// prints them (labels, VersaWorks sheets, packing slips), reports this
    /// computer's printers and folders every 5 minutes, and checks for a
    /// newer app every hour.
    /// </summary>
    internal sealed class Station
    {
        private readonly Site site;
        private readonly Config config;
        private readonly SemaphoreSlim busy = new SemaphoreSlim(1, 1);
        private Timer timer;
        private DateTime lastReport = DateTime.MinValue;
        private DateTime lastUpdate = DateTime.Now;

        public Dictionary<string, object> Setup { get; private set; } = new Dictionary<string, object>();
        public bool Online { get; private set; }
        public bool Paused { get; set; }
        public string LastError { get; private set; } = "";
        public DateTime LastCheck { get; private set; } = DateTime.MinValue;
        public string ScannerStatus = "";

        /// <summary>Recent jobs this app handled, newest first (for the Print queue screen).</summary>
        public readonly List<string> Done = new List<string>();

        public event Action Changed;
        public event Action<string, bool> Note;     // text, isWarning
        public event Action<UpdateInfo> UpdateReady;

        public Station(Site site, Config config) { this.site = site; this.config = config; }

        /* ---------- Vinyl swap prompt (owner 2026-12-18) ----------
           A sheet for a vinyl other than the one loaded waits here (still
           pending on the site) and the window shows "Load Holographic". Once
           "Loaded" is pressed the app remembers that vinyl and sends it.
           Labels and packing slips never wait. */

        /// <summary>The vinyl a waiting sheet needs, or "" when nothing waits.</summary>
        public string NeedsVinyl { get; private set; } = "";
        /// <summary>Order numbers of the sheets waiting for it.</summary>
        public List<string> WaitingOrders { get; private set; } = new List<string>();
        public event Action SwapNeeded;
        public string Vinyl => config.Vinyl;

        /// <summary>"Loaded": that vinyl is on the printer now; send what waits for it.</summary>
        public Task Loaded(string material)
        {
            config.Vinyl = material;
            try { config.Save(); } catch (Exception e) { Log.Warn("Couldn't save the loaded vinyl: " + e.Message); }
            Log.Info("Vinyl loaded: " + material + ".");
            NeedsVinyl = "";
            WaitingOrders = new List<string>();
            Changed?.Invoke();
            return CheckNow();
        }

        private static string Mat(Dictionary<string, object> job) => job.Str("material") != "" ? job.Str("material") : "Other";

        public void Start()
        {
            timer = new Timer(_ => { var _t = Tick(); }, null, 500, 5000);
        }

        public void Stop() => timer?.Dispose();

        /// <summary>Check right away (Check now, or after a label was bought).</summary>
        public Task CheckNow() => Tick(force: true);

        private async Task Tick(bool force = false)
        {
            if (!await busy.WaitAsync(force ? 30000 : 0).ConfigureAwait(false)) return;
            try
            {
                if ((DateTime.Now - lastUpdate).TotalMinutes >= 60)
                {
                    lastUpdate = DateTime.Now;
                    var info = await Updater.Check(site).ConfigureAwait(false);
                    if (info != null) UpdateReady?.Invoke(info);
                }
                if (!Paused) await Check().ConfigureAwait(false);
            }
            catch (Exception e)
            {
                Log.Error("Check failed: " + e.Message);
            }
            finally
            {
                busy.Release();
                Changed?.Invoke();
            }
        }

        private async Task Check()
        {
            Dictionary<string, object> data;
            try
            {
                data = await site.Get("admin/next/print-queue").ConfigureAwait(false);
            }
            catch (Exception e)
            {
                if (e.Message != LastError) Log.Error("Can't reach the site: " + e.Message);
                LastError = e.Message;
                Online = false;
                return;
            }
            Setup = data.Obj("setup");
            if (!Online) Log.Info("Connected to " + site.Root + ".");
            Online = true;
            LastError = "";
            LastCheck = DateTime.Now;

            if ((DateTime.Now - lastReport).TotalMinutes >= 5)
            {
                // A report that fails must never hold up printing.
                try { await Report().ConfigureAwait(false); }
                catch (Exception e) { lastReport = DateTime.Now; Log.Warn("Report failed: " + e.Message); }
            }

            var jobs = data.List("jobs");
            string need = "";
            var waiting = new List<string>();
            foreach (var job in jobs)
            {
                if (config.SwapPrompt && job.Str("kind") == "sheet" && !string.Equals(Mat(job), config.Vinyl, StringComparison.OrdinalIgnoreCase))
                {
                    // Oldest waiting sheet decides which vinyl to ask for; others for it wait with it.
                    if (need == "") need = Mat(job);
                    if (string.Equals(Mat(job), need, StringComparison.OrdinalIgnoreCase)) waiting.Add(job.Str("number"));
                    continue;
                }
                await Run(job).ConfigureAwait(false);
            }
            var changed = need != NeedsVinyl;
            NeedsVinyl = need;
            WaitingOrders = waiting.Distinct().ToList();
            if (changed && need != "")
            {
                Log.Info($"Waiting for {need} vinyl ({string.Join(", ", WaitingOrders)}).");
                SwapNeeded?.Invoke();
            }
        }

        public async Task Report()
        {
            var folders = new Dictionary<string, object>();
            foreach (var kv in Setup.Obj("hot_folders"))
            {
                var path = Convert.ToString(kv.Value);
                if (!string.IsNullOrEmpty(path)) folders[path] = Directory.Exists(path);
            }
            var def = Setup.Str("default_hot_folder");
            if (def != "") folders[def] = Directory.Exists(def);
            var r = await site.Post("admin/next/print-queue/station", new Dictionary<string, object>
            {
                ["computer"] = Environment.MachineName,
                ["version"] = App.Version,
                ["printers"] = Printing.PrinterNames(),
                ["default_printer"] = Printing.DefaultPrinter(),
                ["pdf_printer"] = Printing.FindSumatra() != null,
                ["folders"] = folders,
                ["packing_slips"] = Setup.Bool("print_slips") ? "built in" : "off",
                ["scanner"] = ScannerStatus,
            }).ConfigureAwait(false);
            if (r.Get("setup") != null) Setup = r.Obj("setup");
            lastReport = DateTime.Now;
        }

        private string HotFolder(string material)
        {
            foreach (var kv in Setup.Obj("hot_folders"))
                if (string.Equals(kv.Key, material, StringComparison.OrdinalIgnoreCase) && !string.IsNullOrEmpty(Convert.ToString(kv.Value)))
                    return Convert.ToString(kv.Value);
            return Setup.Str("default_hot_folder");
        }

        private string SlipPrinter()
        {
            var p = Setup.Str("slip_printer");
            if (p == "") p = Setup.Str("label_printer");
            return p != "" ? p : Printing.DefaultPrinter();
        }

        private async Task<string> JobFile(Dictionary<string, object> job)
        {
            Directory.CreateDirectory(App.WorkDir);
            var file = Path.Combine(App.WorkDir, "job-" + job.Str("id") + ".pdf");
            await site.Download("admin/next/print-queue/" + job.Str("id") + "/file", file).ConfigureAwait(false);
            var head = new byte[4];
            using (var fs = File.OpenRead(file)) fs.Read(head, 0, 4);
            if (System.Text.Encoding.ASCII.GetString(head) != "%PDF")
            {
                File.Delete(file);
                throw new Exception("The site didn't send a PDF.");
            }
            return file;
        }

        private async Task SetStatus(Dictionary<string, object> job, string status, string note = "")
        {
            try
            {
                await site.Post("admin/next/print-queue/" + job.Str("id"), new Dictionary<string, object> { ["status"] = status, ["note"] = note }).ConfigureAwait(false);
            }
            catch (Exception e)
            {
                Log.Error($"Couldn't mark job {job.Str("id")} {status}: {e.Message}");
            }
        }

        private void Remember(string text)
        {
            lock (Done)
            {
                Done.Insert(0, DateTime.Now.ToString("h:mm tt") + "  " + text);
                if (Done.Count > 60) Done.RemoveAt(Done.Count - 1);
            }
        }

        private async Task Run(Dictionary<string, object> job)
        {
            string pdf = null;
            var kind = job.Str("kind");
            var number = job.Str("number");
            try
            {
                if (kind == "slip")
                {
                    var printer = SlipPrinter();
                    if (printer == "") throw new Exception("No packing slip printer is picked on the Print station page.");
                    var slip = await site.Get("admin/next/print-queue/" + job.Str("id") + "/slip").ConfigureAwait(false);
                    var barcode = slip.Str("barcode");
                    if (barcode == "" && job.Int("order_id") > 0) barcode = "P" + job.Int("order_id");
                    Printing.PackingSlip(slip.List("lines"), printer, barcode, slip.Strings("qr"));
                    await SetStatus(job, "printed").ConfigureAwait(false);
                    Log.Info($"Packing slip for order {number} -> {printer}");
                    Remember($"Packing slip · {number}");
                }
                else if (kind == "sheet")
                {
                    var material = job.Str("material");
                    var folder = HotFolder(material);
                    if (folder == "") throw new Exception($"No VersaWorks hot folder is set for {(material != "" ? material : "this material")}.");
                    pdf = await JobFile(job).ConfigureAwait(false);
                    var dest = Printing.ToHotFolder(pdf, folder, job.Str("filename"));
                    await SetStatus(job, "printed").ConfigureAwait(false);
                    Log.Info($"Order {number} {material} sheet -> {dest}");
                    Remember($"Sheet → VersaWorks {folder} · {number}");
                    Note?.Invoke($"Order {number}: {material} sheet sent to VersaWorks.", false);
                }
                else
                {
                    var printer = Setup.Str("label_printer");
                    if (printer == "") throw new Exception("No label printer is picked on the Print station page.");
                    pdf = await JobFile(job).ConfigureAwait(false);
                    Printing.PdfToPrinter(pdf, printer);
                    await SetStatus(job, "printed").ConfigureAwait(false);
                    var what = kind == "invoice" ? "Customs invoice" : "Shipping label";
                    Log.Info($"{what} for order {number} -> {printer}");
                    Remember($"{what} · {number}");
                    LabelPrinted?.Invoke(job.Int("order_id"));
                }
            }
            catch (Exception e)
            {
                Log.Error($"Job {job.Str("id")} (order {number}, {kind}) failed: {e.Message}");
                await SetStatus(job, "failed", e.Message).ConfigureAwait(false);
                Remember($"Didn't print: {kind} · {number} ({e.Message})");
                Note?.Invoke($"Order {number} didn't print: {e.Message}", true);
                if (kind == "label") LabelFailed?.Invoke(job.Int("order_id"), e.Message);
            }
            finally
            {
                if (pdf != null) try { File.Delete(pdf); } catch { }
            }
        }

        /// <summary>A shipping label for this order id came out of the label printer.</summary>
        public event Action<int> LabelPrinted;
        public event Action<int, string> LabelFailed;

        public string Summary()
        {
            if (Paused) return "Paused";
            if (!Online) return LastError != "" ? "Can't reach the site" : "Starting…";
            var bits = new List<string>();
            if (Setup.Bool("print_labels") && Setup.Str("label_printer") != "") bits.Add("labels");
            bits.Add("VersaWorks");
            if (Setup.Bool("print_slips")) bits.Add("packing slips");
            return "On: " + string.Join(", ", bits);
        }
    }
}
