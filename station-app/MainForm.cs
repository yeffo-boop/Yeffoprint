using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Linq;
using System.Threading.Tasks;
using System.Windows.Forms;

namespace YeffoPrintStation
{
    internal static class Theme
    {
        // Station 3.0: the dashboard's colors (#0b0d18 page, #12152a cards, #080a14 side rail).
        public static readonly Color Bg = Color.FromArgb(11, 13, 24);
        public static readonly Color Card = Color.FromArgb(18, 21, 42);
        public static readonly Color Nav = Color.FromArgb(8, 10, 20);
        public static readonly Color NavOn = Color.FromArgb(29, 33, 64);
        public static readonly Color NavHover = Color.FromArgb(20, 23, 44);
        public static readonly Color Line = Color.FromArgb(37, 41, 70);
        public static readonly Color Text = Color.FromArgb(232, 236, 244);
        public static readonly Color Muted = Color.FromArgb(141, 150, 173);
        public static readonly Color Green = Color.FromArgb(53, 208, 127);
        public static readonly Color GreenBg = Color.FromArgb(16, 52, 36);
        public static readonly Color Cyan = Color.FromArgb(0, 174, 239);
        public static readonly Color CyanBg = Color.FromArgb(15, 93, 138);
        public static readonly Color Magenta = Color.FromArgb(236, 0, 140);
        public static readonly Color Yellow = Color.FromArgb(255, 230, 0);
        public static readonly Color WarnBg = Color.FromArgb(42, 20, 38);
        public static readonly Color WarnLine = Color.FromArgb(122, 37, 80);

        public static Font F(float size, FontStyle style = FontStyle.Regular) => new Font("Segoe UI", size, style);
        public static readonly Font Title = new Font("Georgia", 22f, FontStyle.Bold);
        public static readonly Font Body = F(10.5f);
        public static readonly Font BodyBold = F(10.5f, FontStyle.Bold);
        public static readonly Font Small = F(9f);
        public static readonly Font SmallBold = F(8.5f, FontStyle.Bold);
        public static readonly Font Big = F(15f, FontStyle.Bold);
    }

    internal sealed class FlatButton : Button
    {
        public FlatButton(string text, Color back, Color fore)
        {
            Text = text;
            FlatStyle = FlatStyle.Flat;
            FlatAppearance.BorderSize = 0;
            BackColor = back;
            ForeColor = fore;
            Font = Theme.BodyBold;
            Height = 44;
            Cursor = Cursors.Hand;
            UseVisualStyleBackColor = false;
        }
    }

    internal sealed class MainForm : Form
    {
        private readonly Config config;
        private readonly Site site;
        private readonly Station station;
        private readonly Scanner scanner;
        private readonly Pack pack;
        private readonly NotifyIcon tray = new NotifyIcon();
        private readonly ToolStripMenuItem trayStatus = new ToolStripMenuItem("Starting…") { Enabled = false };
        private readonly ToolStripMenuItem trayPause = new ToolStripMenuItem("Pause printing");
        private readonly bool startHidden;
        private bool quitting;
        private UpdateInfo pendingUpdate;
        private readonly Icon iconOn, iconOff, iconPaused;

        // Navigation and views.
        private readonly Panel nav = new Panel { Dock = DockStyle.Left, Width = 210, BackColor = Theme.Nav, Padding = new Padding(12, 18, 12, 12) };
        private readonly Panel content = new Panel { Dock = DockStyle.Fill, BackColor = Theme.Bg, Padding = new Padding(26, 20, 26, 20) };
        private readonly Dictionary<string, NavItem> navItems = new Dictionary<string, NavItem>();
        private readonly StatusStripBar statusBar = new StatusStripBar();

        // Vinyl swap prompt: across the top of every tab while a sheet waits.
        private readonly Panel swapBanner = new Panel { Dock = DockStyle.Top, Height = 0, BackColor = Theme.WarnBg, Padding = new Padding(18, 10, 14, 10), Visible = false };
        private readonly Label swapTitle = new Label { Dock = DockStyle.Top, Height = 34, Font = Theme.F(16f, FontStyle.Bold), ForeColor = Theme.Text, AutoEllipsis = true };
        private readonly Label swapText = new Label { Dock = DockStyle.Fill, Font = Theme.Body, ForeColor = Theme.Muted, AutoEllipsis = true };
        private readonly FlatButton swapButton = new FlatButton("Loaded, send it", Theme.Magenta, Color.White) { Dock = DockStyle.Right, Width = 190 };
        private readonly CheckBox swapPick = new CheckBox { Text = "Ask me to load the right vinyl before a sheet goes to VersaWorks", AutoSize = true, Font = Theme.Body, ForeColor = Theme.Text, Margin = new Padding(0, 6, 0, 4) };
        private readonly Dictionary<string, Panel> views = new Dictionary<string, Panel>();
        private readonly Label devices = new Label { Dock = DockStyle.Bottom, Height = 40, ForeColor = Theme.Muted, Font = Theme.Small, TextAlign = ContentAlignment.BottomLeft };

        // Pack view.
        private readonly Label title = new Label { Dock = DockStyle.Top, Height = 44, Font = Theme.Title, ForeColor = Theme.Text, AutoEllipsis = true };
        private readonly Label subtitle = new Label { Dock = DockStyle.Top, Height = 26, Font = Theme.Body, ForeColor = Theme.Muted, AutoEllipsis = true };
        private readonly Panel scanBar = new Panel { Dock = DockStyle.Top, Height = 50, BackColor = Color.FromArgb(19, 32, 58), Padding = new Padding(14, 10, 14, 10) };
        private readonly Label scanText = new Label { Dock = DockStyle.Fill, Font = Theme.Body, ForeColor = Theme.Text, TextAlign = ContentAlignment.MiddleLeft, AutoEllipsis = true };
        private readonly TextBox typed = new TextBox { Dock = DockStyle.Right, Width = 220, Font = Theme.Body, BackColor = Color.FromArgb(13, 22, 40), ForeColor = Theme.Cyan, BorderStyle = BorderStyle.FixedSingle };
        private readonly Label warning = new Label { Dock = DockStyle.Top, Height = 0, Font = Theme.BodyBold, ForeColor = Theme.Text, BackColor = Theme.WarnBg, Padding = new Padding(14, 0, 14, 0), TextAlign = ContentAlignment.MiddleLeft, AutoEllipsis = true };
        private readonly ItemList items;
        private readonly Panel side = new Panel { Dock = DockStyle.Right, Width = 340, Padding = new Padding(16, 0, 0, 0), BackColor = Theme.Bg };
        private readonly InfoCard shipCard = new InfoCard { Dock = DockStyle.Top, Height = 210 };
        private readonly InfoCard today = new InfoCard { Dock = DockStyle.Fill, BodyFont = Theme.Small };
        private readonly Panel buttons = new Panel { Dock = DockStyle.Bottom, Height = 60, Padding = new Padding(0, 14, 0, 0) };
        private readonly FlatButton mainButton = new FlatButton("Scan a packing slip", Theme.CyanBg, Color.FromArgb(159, 215, 245)) { Dock = DockStyle.Fill };
        private readonly FlatButton shortButton = new FlatButton("Pack short…", Theme.NavOn, Theme.Text) { Dock = DockStyle.Right, Width = 150 };
        private readonly FlatButton dashButton = new FlatButton("Open order", Theme.NavOn, Theme.Text) { Dock = DockStyle.Right, Width = 190 };
        private readonly FlatButton closeButton = new FlatButton("Close box", Theme.NavOn, Theme.Text) { Dock = DockStyle.Right, Width = 130 };

        // Print queue view.
        private readonly TextBox queueText = new TextBox { Dock = DockStyle.Fill, Multiline = true, ReadOnly = true, ScrollBars = ScrollBars.Vertical, BackColor = Theme.Card, ForeColor = Theme.Text, BorderStyle = BorderStyle.None, Font = new Font("Consolas", 10f) };
        private readonly Label queueStatus = new Label { Dock = DockStyle.Top, Height = 34, Font = Theme.BodyBold, ForeColor = Theme.Text };
        private readonly List<string> logTail = new List<string>();

        // Settings view.
        private readonly ComboBox scannerPick = new ComboBox { DropDownStyle = ComboBoxStyle.DropDownList, Width = 360, Font = Theme.Body, BackColor = Theme.Card, ForeColor = Theme.Text, FlatStyle = FlatStyle.Flat };
        private readonly Label settingsInfo = new Label { AutoSize = false, Width = 760, Height = 220, Font = Theme.Body, ForeColor = Theme.Text };

        public MainForm(Config config, bool startHidden)
        {
            this.config = config;
            this.startHidden = startHidden;
            site = new Site(config);
            station = new Station(site, config);
            scanner = new Scanner(() => config.Scanner);
            pack = new Pack(site, station);
            items = new ItemList(pack) { Dock = DockStyle.Fill };

            Text = "YeffoDesign Station " + App.Version;
            BackColor = Theme.Bg;
            ForeColor = Theme.Text;
            Font = Theme.Body;
            MinimumSize = new Size(1100, 700);
            Size = new Size(1360, 860);
            StartPosition = FormStartPosition.CenterScreen;
            KeyPreview = true;
            try { Icon = Icon.ExtractAssociatedIcon(App.ExePath); } catch { }

            iconOn = TrayIcon(Color.FromArgb(0, 168, 214));
            iconOff = TrayIcon(Color.FromArgb(214, 0, 110));
            iconPaused = TrayIcon(Color.FromArgb(140, 140, 140));

            BuildNav();
            BuildPackView();
            BuildPrintView();
            BuildQueueView();
            BuildSettingsView();
            BuildSwapBanner();
            Controls.Add(content);
            Controls.Add(nav);
            Controls.Add(statusBar);
            Show("pack");
            BuildTray();

            Pack.SetUi(this);
            pack.Changed += () => Ui(RenderPack);
            station.Changed += () => Ui(() => { RenderStatus(); RenderSwap(); });
            station.SwapNeeded += () => Ui(() =>
            {
                RenderSwap();
                if (!Visible || WindowState == FormWindowState.Minimized) ShowWindow();
                tray.ShowBalloonTip(6000, "Load " + station.NeedsVinyl + " vinyl", "A sheet is waiting. Press Loaded in the station window to send it to VersaWorks.", ToolTipIcon.Warning);
                System.Media.SystemSounds.Exclamation.Play();
            });
            station.Note += (text, warn) => Ui(() => tray.ShowBalloonTip(4000, "YeffoPrint Station", text, warn ? ToolTipIcon.Warning : ToolTipIcon.Info));
            station.UpdateReady += info => Ui(() => { pendingUpdate = info; _ = MaybeUpdate(); });
            scanner.Changed += () => Ui(() => { station.ScannerStatus = scanner.Status; RenderStatus(); });
            scanner.Scanned += code => Ui(() => OnScan(code));
            Log.Line += line => Ui(() =>
            {
                logTail.Add(line);
                if (logTail.Count > 200) logTail.RemoveAt(0);
                if (views["queue"].Visible) RenderQueue();
            });
        }

        private void Ui(Action a)
        {
            if (IsDisposed) return;
            if (IsHandleCreated && InvokeRequired) BeginInvoke(a);
            else if (IsHandleCreated) a();
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            if (startHidden) Hide();
            station.Start();
            scanner.Start();
            _ = pack.LoadToday();
            RenderPack();
            typed.Focus();
        }

        protected override void SetVisibleCore(bool value)
        {
            base.SetVisibleCore(value);
        }

        protected override void WndProc(ref Message m)
        {
            if (NativeMethods.WM_SHOWSTATION > 0 && m.Msg == NativeMethods.WM_SHOWSTATION) ShowWindow();
            base.WndProc(ref m);
        }

        protected override void OnFormClosing(FormClosingEventArgs e)
        {
            // The window closes to the tray; Quit (tray menu) really stops it.
            if (!quitting && e.CloseReason == CloseReason.UserClosing)
            {
                e.Cancel = true;
                Hide();
                tray.ShowBalloonTip(2500, "YeffoPrint Station", "Still running here. Scans bring the window back.", ToolTipIcon.Info);
                return;
            }
            station.Stop();
            scanner.Dispose();
            tray.Visible = false;
            base.OnFormClosing(e);
        }

        private void ShowWindow()
        {
            Show();
            if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
            Activate();
            BringToFront();
        }

        private void Quit()
        {
            quitting = true;
            Log.Info("Quit from the tray.");
            Close();
        }

        /* ---------- Scans and keys ---------- */

        private void OnScan(string code)
        {
            if (!Visible || WindowState == FormWindowState.Minimized) ShowWindow();
            Show("pack");
            _ = pack.Scan(code);
        }

        protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
        {
            if (keyData == Keys.Escape && pack.Ship == ShipState.Countdown)
            {
                pack.StopCountdown("Stopped. Press Buy label when it's ready.");
                return true;
            }
            return base.ProcessCmdKey(ref msg, keyData);
        }

        /* ---------- Layout ---------- */

        private void BuildNav()
        {
            var brand = new BrandMark();
            var list = new FlowLayoutPanel { Dock = DockStyle.Top, Height = 300, FlowDirection = FlowDirection.TopDown, WrapContents = false, BackColor = Theme.Nav, Padding = new Padding(0, 14, 0, 0) };
            // Segoe MDL2 / Fluent icon code points: Package, Print, 3D printer, Home, History, Settings.
            foreach (var (id, glyph, text) in new[] { ("pack", "\uE7B8", "Pack"), ("print", "\uE749", "Print"), ("print3d", "\uE914", "3D Print"), ("admin", "\uE80F", "Admin"), ("queue", "\uE81C", "Print queue"), ("settings", "\uE713", "Settings") })
            {
                var item = new NavItem(glyph, text);
                item.Click += (s, e) => Show(id);
                navItems[id] = item;
                list.Controls.Add(item);
            }
            devices.Text = "Version " + App.Version;
            nav.Controls.Add(devices);
            nav.Controls.Add(list);
            nav.Controls.Add(brand);
        }

        private Panel View(string id)
        {
            var p = new Panel { Dock = DockStyle.Fill, BackColor = Theme.Bg, Visible = false };
            views[id] = p;
            content.Controls.Add(p);
            return p;
        }

        private string shown = "";

        private void Show(string id)
        {
            // Print, 3D Print and Admin share the one dashboard view (one WebView2):
            // Print opens on Print runs, 3D Print on the 3D prints to make, Admin on Home.
            var view = id == "admin" || id == "print3d" ? "print" : id;
            foreach (var kv in views) kv.Value.Visible = kv.Key == view;
            foreach (var kv in navItems) kv.Value.On = kv.Key == id;
            if (id == "queue") { RenderQueue(); _ = LoadRecentJobs(); }
            if (id == "settings") RenderSettings();
            if (id == "pack") typed.Focus();
            if (id == "print" && (shown != "print" || !printOpened)) { printOpened = true; dashboard.Go("print-runs"); }
            if (id == "admin" && shown != "admin") { printOpened = true; dashboard.Go("dashboard"); }
            if (id == "print3d" && shown != "print3d") { printOpened = true; dashboard.Go("print-3d"); }
            if (view == "print") dashboard.SetShortcuts(id == "print3d");
            shown = id;
        }

        private void BuildPackView()
        {
            var v = View("pack");
            typed.KeyDown += (s, e) =>
            {
                if (e.KeyCode != Keys.Enter) return;
                e.SuppressKeyPress = true;
                var code = typed.Text.Trim();
                typed.Clear();
                if (code != "") _ = pack.Scan(code);
            };
            var hint = new Label { Text = "Type or scan  ", Dock = DockStyle.Right, Width = 110, ForeColor = Theme.Muted, Font = Theme.Small, TextAlign = ContentAlignment.MiddleRight };
            scanBar.Controls.Add(scanText);
            scanBar.Controls.Add(hint);
            scanBar.Controls.Add(typed);

            today.Margin = new Padding(0);
            var gap = new Panel { Dock = DockStyle.Top, Height = 16 };
            side.Controls.Add(today);
            side.Controls.Add(gap);
            side.Controls.Add(shipCard);

            var center = new Panel { Dock = DockStyle.Fill, BackColor = Theme.Card, Padding = new Padding(18, 12, 18, 12) };
            center.Controls.Add(items);
            var middle = new Panel { Dock = DockStyle.Fill, Padding = new Padding(0, 14, 0, 0) };
            middle.Controls.Add(center);
            middle.Controls.Add(side);

            mainButton.Click += async (s, e) => await MainAction();
            shortButton.Click += async (s, e) =>
            {
                var note = Prompt("Pack short", "What's missing? It's saved as a note on the order and no label is bought.");
                if (note != null) await pack.PackShort(note);
            };
            dashButton.Click += (s, e) => { if (pack.Box != null) ShowDashboard(pack.Ship == ShipState.Held ? "ship/" + pack.BoxPath : "order/" + pack.Box.Int("id")); };
            closeButton.Click += (s, e) => pack.Close();
            buttons.Controls.Add(mainButton);
            buttons.Controls.Add(Spacer());
            buttons.Controls.Add(shortButton);
            buttons.Controls.Add(Spacer());
            buttons.Controls.Add(dashButton);
            buttons.Controls.Add(Spacer());
            buttons.Controls.Add(closeButton);

            v.Controls.Add(middle);
            v.Controls.Add(buttons);
            v.Controls.Add(warning);
            v.Controls.Add(new Panel { Dock = DockStyle.Top, Height = 12 });
            v.Controls.Add(scanBar);
            v.Controls.Add(new Panel { Dock = DockStyle.Top, Height = 12 });
            v.Controls.Add(subtitle);
            v.Controls.Add(title);
        }

        private readonly List<Panel> spacers = new List<Panel>();
        private Panel Spacer() { var p = new Panel { Dock = DockStyle.Right, Width = 12 }; spacers.Add(p); return p; }

        private DashboardView dashboard;

        /// <summary>The Print tab: the dashboard inside the app (DashboardView).</summary>
        private void BuildPrintView()
        {
            var v = View("print");
            dashboard = new DashboardView(site);
            v.Controls.Add(dashboard);
        }

        /// <summary>Opens a dashboard route in the Print tab instead of a browser.</summary>
        private void ShowDashboard(string route)
        {
            ShowWindow();
            Show("print");
            dashboard.Go(route);
        }

        private bool printOpened;

        private void BuildQueueView()
        {
            var v = View("queue");
            var bar = new FlowLayoutPanel { Dock = DockStyle.Bottom, Height = 58, Padding = new Padding(0, 12, 0, 0) };
            var check = new FlatButton("Check now", Theme.CyanBg, Color.FromArgb(159, 215, 245)) { Width = 150 };
            check.Click += async (s, e) => { await station.CheckNow(); RenderQueue(); };
            var pause = new FlatButton("Pause printing", Theme.NavOn, Theme.Text) { Width = 170 };
            pause.Click += (s, e) => { TogglePause(); pause.Text = station.Paused ? "Resume printing" : "Pause printing"; };
            var log = new FlatButton("Open log", Theme.NavOn, Theme.Text) { Width = 130 };
            log.Click += (s, e) => { try { Process.Start("notepad.exe", "\"" + Log.PathName + "\""); } catch { } };
            var page = new FlatButton("Print station page", Theme.NavOn, Theme.Text) { Width = 190 };
            page.Click += (s, e) => ShowDashboard("print-station");
            bar.Controls.AddRange(new Control[] { check, pause, log, page });
            // Recent jobs from the site with "Again" (moved here from the Print station page, rebuild step 7).
            var recentHead = new Label { Text = "Recent print jobs", Dock = DockStyle.Top, Height = 30, Font = Theme.BodyBold, ForeColor = Theme.Text, TextAlign = ContentAlignment.BottomLeft };
            var split = new Panel { Dock = DockStyle.Fill };
            var recentBox = new Panel { Dock = DockStyle.Top, Height = 330, Padding = new Padding(0, 0, 0, 14) };
            recentBox.Controls.Add(recent);
            recentBox.Controls.Add(recentHead);
            var logHead = new Label { Text = "This computer", Dock = DockStyle.Top, Height = 30, Font = Theme.BodyBold, ForeColor = Theme.Text, TextAlign = ContentAlignment.BottomLeft };
            split.Controls.Add(queueText);
            split.Controls.Add(logHead);
            split.Controls.Add(recentBox);
            v.Controls.Add(split);
            v.Controls.Add(bar);
            v.Controls.Add(queueStatus);
        }

        private readonly FlowLayoutPanel recent = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true, BackColor = Theme.Card, Padding = new Padding(10) };
        private bool loadingRecent;

        /// <summary>The site's last 30 print jobs (GET print-queue?history=1), newest first.</summary>
        private async Task LoadRecentJobs()
        {
            if (loadingRecent) return;
            loadingRecent = true;
            try
            {
                var data = await site.Get("admin/next/print-queue?history=1");
                RenderRecent(data.List("jobs"), "");
            }
            catch (Exception ex)
            {
                RenderRecent(new List<Dictionary<string, object>>(), "Couldn't load recent jobs: " + ex.Message);
            }
            finally { loadingRecent = false; }
        }

        private static readonly Dictionary<string, string> JobStatus = new Dictionary<string, string>
        {
            ["pending"] = "Waiting", ["uploading"] = "Uploading", ["printed"] = "Printed", ["failed"] = "Didn't print", ["cancelled"] = "Cancelled",
        };

        private void RenderRecent(List<Dictionary<string, object>> jobs, string error)
        {
            recent.SuspendLayout();
            foreach (Control c in recent.Controls.Cast<Control>().ToList()) c.Dispose();
            recent.Controls.Clear();
            var width = Math.Max(400, recent.ClientSize.Width - 30);
            if (error != "" || jobs.Count == 0)
                recent.Controls.Add(new Label { Text = error != "" ? error : "Nothing sent yet.", AutoSize = false, Width = width, Height = 30, ForeColor = Theme.Muted, Font = Theme.Body });
            foreach (var job in jobs)
            {
                var sheet = job.Str("kind") == "sheet";
                var status = JobStatus.TryGetValue(job.Str("status"), out var st) ? st : job.Str("status");
                if (sheet && job.Str("status") == "printed") status = "In VersaWorks";
                var what = sheet ? "VersaWorks sheet" + (job.Str("material") != "" ? " · " + job.Str("material") : "") : job.Str("kind") == "slip" ? "Packing slip" : job.Str("kind") == "invoice" ? "Customs invoice" : "Label";
                var number = job.Str("number");
                var when = DateTime.TryParse(job.Str("created"), out var created) ? created.ToLocalTime().ToString("MMM d, h:mm tt") : "";
                var row = new Panel { Width = width, Height = 46, Margin = new Padding(0, 0, 0, 6), BackColor = Theme.Bg };
                var text = new Label
                {
                    Text = what + " for " + (number.All(char.IsDigit) ? "#" : "") + number + "\n" + string.Join(" · ", new[] { job.Str("customer"), when, job.Str("status") == "failed" ? job.Str("note") : "" }.Where(x => x != "")),
                    Dock = DockStyle.Fill, ForeColor = Theme.Text, Font = Theme.Small, Padding = new Padding(10, 4, 0, 0), AutoEllipsis = true,
                };
                var pill = new Label
                {
                    Text = status, Dock = DockStyle.Right, Width = 120, TextAlign = ContentAlignment.MiddleCenter, Font = Theme.SmallBold,
                    ForeColor = job.Str("status") == "failed" ? Theme.Magenta : job.Str("status") == "printed" ? Theme.Green : Theme.Yellow,
                };
                var again = job.Str("status") != "pending" && job.Str("status") != "uploading" && (!sheet || job.Bool("has_file"));
                row.Controls.Add(text);
                row.Controls.Add(pill);
                if (again)
                {
                    var b = new FlatButton("Again", Theme.NavOn, Theme.Text) { Dock = DockStyle.Right, Width = 90, Height = 46, Font = Theme.Small };
                    var id = job.Str("id");
                    b.Click += async (s, e) =>
                    {
                        b.Enabled = false;
                        b.Text = "Queued…";
                        try
                        {
                            // Back in the queue: this station prints it on its next check.
                            await site.Post("admin/next/print-queue/" + id, new Dictionary<string, object> { ["status"] = "pending" });
                            Log.Info("Print again: " + what + " for " + number + ".");
                            await station.CheckNow();
                        }
                        catch (Exception ex) { MessageBox.Show(ex.Message, "Couldn't queue it again"); }
                        await LoadRecentJobs();
                    };
                    row.Controls.Add(b);
                }
                recent.Controls.Add(row);
            }
            recent.ResumeLayout();
        }

        private void BuildSwapBanner()
        {
            var stripe = new Panel { Dock = DockStyle.Left, Width = 6, BackColor = Theme.Magenta };
            var gap = new Panel { Dock = DockStyle.Left, Width = 14 };
            var body = new Panel { Dock = DockStyle.Fill };
            body.Controls.Add(swapText);
            body.Controls.Add(swapTitle);
            swapButton.Click += async (s, e) =>
            {
                var m = station.NeedsVinyl;
                if (m == "") return;
                swapButton.Enabled = false;
                swapButton.Text = "Sending…";
                await station.Loaded(m);
                swapButton.Text = "Loaded, send it";
                swapButton.Enabled = true;
            };
            swapBanner.Controls.Add(body);
            swapBanner.Controls.Add(gap);
            swapBanner.Controls.Add(stripe);
            swapBanner.Controls.Add(swapButton);
            content.Controls.Add(swapBanner);
        }

        private void RenderSwap()
        {
            var need = station.NeedsVinyl;
            if (need == "")
            {
                swapBanner.Visible = false;
                swapBanner.Height = 0;
                return;
            }
            swapTitle.Text = "Load " + need + " vinyl";
            var orders = station.WaitingOrders.Select(n => (n.All(char.IsDigit) ? "#" : "") + n).ToList();
            swapText.Text = (station.Vinyl != "" ? "Take off " + station.Vinyl + ". " : "") +
                (orders.Count == 1 ? "Order " + orders[0] + "'s sheet is" : orders.Count + " sheets are") + " waiting" +
                (orders.Count > 1 ? " (" + string.Join(", ", orders.Take(6)) + ")" : "") + ". VersaWorks gets " + (orders.Count == 1 ? "it" : "them") + " when you press Loaded.";
            swapBanner.Height = 84;
            swapBanner.Visible = true;
        }

        private void BuildSettingsView()
        {
            var v = View("settings");
            var flow = new FlowLayoutPanel { Dock = DockStyle.Fill, FlowDirection = FlowDirection.TopDown, WrapContents = false, AutoScroll = true };
            var h = new Label { Text = "Settings", Font = Theme.Title, ForeColor = Theme.Text, AutoSize = true, Margin = new Padding(0, 0, 0, 16) };
            var scanLabel = new Label { Text = "Barcode scanner", Font = Theme.BodyBold, AutoSize = true };
            var scanHelp = new Label
            {
                Text = "Set the scanner to USB serial mode (also called USB COM port, Virtual COM or USB CDC: scan that setup barcode in its manual). Then scans go only to this app, even with VersaWorks in front. In keyboard mode it still works while this window is in front.",
                Width = 760, Height = 60, ForeColor = Theme.Muted, Font = Theme.Small,
            };
            var save = new FlatButton("Save scanner", Theme.CyanBg, Color.FromArgb(159, 215, 245)) { Width = 160, Margin = new Padding(0, 8, 0, 20) };
            save.Click += (s, e) =>
            {
                var pick = scannerPick.SelectedItem as string ?? "Find it automatically";
                config.Scanner = pick.StartsWith("COM") ? pick.Split(' ')[0] : pick.StartsWith("Off") ? "off" : "auto";
                try { config.Save(); Log.Info("Scanner set to " + config.Scanner + "."); } catch (Exception ex) { MessageBox.Show(ex.Message); }
            };
            var page = new FlatButton("Open the Print station page", Theme.NavOn, Theme.Text) { Width = 280, Margin = new Padding(0, 8, 0, 0) };
            page.Click += (s, e) => ShowDashboard("print-station");
            var update = new FlatButton("Check for an update", Theme.NavOn, Theme.Text) { Width = 220, Margin = new Padding(0, 8, 0, 0) };
            update.Click += async (s, e) =>
            {
                var info = await Updater.Check(site);
                if (info == null) { MessageBox.Show("This is the newest version (" + App.Version + ").", "YeffoPrint Station"); return; }
                pendingUpdate = info;
                await MaybeUpdate(force: true);
            };
            var vinylLabel = new Label { Text = "Vinyl swap prompt", Font = Theme.BodyBold, AutoSize = true, Margin = new Padding(0, 4, 0, 0) };
            swapPick.Checked = config.SwapPrompt;
            swapPick.CheckedChanged += (s, e) =>
            {
                config.SwapPrompt = swapPick.Checked;
                try { config.Save(); Log.Info("Vinyl swap prompt " + (config.SwapPrompt ? "on." : "off.")); } catch (Exception ex) { MessageBox.Show(ex.Message); }
                _ = station.CheckNow();
            };
            var vinylHelp = new Label
            {
                Text = "A sheet for a different vinyl than the one loaded waits, and the window shows \"Load Holographic\" (or whichever) until you press Loaded. Labels and packing slips never wait.",
                Width = 760, Height = 44, ForeColor = Theme.Muted, Font = Theme.Small, Margin = new Padding(0, 0, 0, 16),
            };
            flow.Controls.AddRange(new Control[] { h, scanLabel, scanHelp, scannerPick, save, vinylLabel, swapPick, vinylHelp, settingsInfo, page, update });
            v.Controls.Add(flow);
        }

        /* ---------- Rendering ---------- */

        private void RenderStatus()
        {
            var sum = station.Summary();
            trayStatus.Text = sum;
            var tip = "YeffoPrint Station - " + sum;
            tray.Text = tip.Length > 63 ? tip.Substring(0, 63) : tip;
            tray.Icon = station.Paused ? iconPaused : station.Online ? iconOn : iconOff;

            var s = station.Setup;
            var lines = new List<string>
            {
                (scanner.Status.StartsWith("Scanner (") ? "● " : "○ ") + scanner.Status,
                (s.Str("label_printer") != "" ? "● Label printer: " + s.Str("label_printer") : "○ No label printer picked"),
                "● VersaWorks: " + (s.Obj("hot_folders").Count + (s.Str("default_hot_folder") != "" ? 1 : 0)) + " hot folders",
                (station.Online ? "● " : "○ ") + Uri(site.Root) + (station.Online ? " · checked " + Ago(station.LastCheck) : " · " + (station.LastError == "" ? "connecting" : "can't reach")),
            };
            if (station.Paused) lines.Insert(0, "Printing is paused");
            statusBar.Set(lines.Select(l => (l.TrimStart('●', '○', ' '), !l.StartsWith("○") && !l.StartsWith("Printing is paused"))).ToArray());
            if (pack.Box == null || pack.Ship == ShipState.None) RenderShipCard();
            if (views["queue"].Visible) RenderQueue();
        }

        private static string Uri(string root) => root.Replace("https://", "");

        private static string Ago(DateTime t)
        {
            var s = (int)(DateTime.Now - t).TotalSeconds;
            return s < 60 ? s + "s ago" : (s / 60) + "m ago";
        }

        private void RenderQueue()
        {
            queueStatus.Text = station.Summary() + (station.LastError != "" ? " · " + station.LastError : "");
            List<string> done;
            lock (station.Done) done = station.Done.ToList();
            var text = "PRINTED HERE SINCE THE APP STARTED\r\n" + (done.Count == 0 ? "Nothing yet.\r\n" : string.Join("\r\n", done) + "\r\n") +
                       "\r\nLOG\r\n" + string.Join("\r\n", Enumerable.Reverse(logTail).Take(80));
            if (queueText.Text != text) queueText.Text = text;
        }

        private void RenderSettings()
        {
            var keep = config.Scanner;
            scannerPick.Items.Clear();
            scannerPick.Items.Add("Find it automatically");
            foreach (var (port, name) in Scanner.UsbPorts()) scannerPick.Items.Add(port + "  " + name);
            scannerPick.Items.Add("Off");
            scannerPick.SelectedIndex = 0;
            for (int i = 0; i < scannerPick.Items.Count; i++)
            {
                var t = (string)scannerPick.Items[i];
                if ((keep == "off" && t == "Off") || (keep.StartsWith("COM") && t.StartsWith(keep + " "))) scannerPick.SelectedIndex = i;
            }
            var s = station.Setup;
            settingsInfo.Text =
                "Now: " + scanner.Status + "\n" +
                "Vinyl loaded: " + (config.Vinyl == "" ? "not set yet (the first sheet asks)" : config.Vinyl) + "\n\n" +
                "Auto-buy labels after packing: " + (s.Bool("auto_ship") ? $"on, up to ${s.Num("auto_ship_max"):0.00} postage" : "off") + "\n" +
                "Label printer: " + (s.Str("label_printer") == "" ? "not picked" : s.Str("label_printer")) + "\n" +
                "Packing slips: " + (s.Bool("print_slips") ? "on, " + (s.Str("slip_printer") == "" ? "label printer" : s.Str("slip_printer")) : "off") + "\n" +
                "Printers, hot folders and auto-buy are set on the site's Print station page.\n\n" +
                "Site: " + site.Root + "\nThis computer: " + Environment.MachineName + "\nVersion " + App.Version + " (updates itself every hour)\nFolder: " + App.Dir;
        }

        private void RenderPack()
        {
            var box = pack.Box;
            if (box == null)
            {
                title.Text = "Pack";
                subtitle.Text = "Scan a packing slip to start. Then scan each print sheet panel header, and tap anything without a code.";
            }
            else
            {
                title.Text = "#" + box.Str("number") + " · " + box.Str("customer");
                var addons = box.List("orders").Where(o => o.Bool("addon")).Select(o => "#" + o.Str("number")).ToList();
                var bits = new List<string>();
                if (addons.Count > 0) bits.Add("Ships with add-on " + string.Join(", ", addons));
                if (box.Str("shipping_method") != "") bits.Add(box.Str("shipping_method"));
                bits.Add(box.Str("status_label"));
                if (box.Bool("done")) bits.Add(box.Str("short") != "" ? "packed short" : "packed");
                subtitle.Text = string.Join(" · ", bits);
            }

            scanText.Text = pack.LastScan == "" ? "Waiting for a scan. " + scanner.Status : "Last scan: " + pack.LastScan + "   " + pack.LastScanNote;
            warning.Text = pack.Warning;
            warning.Height = pack.Warning == "" ? 0 : 46;

            RenderShipCard();
            RenderToday();
            items.Invalidate();

            bool open = box != null;
            shortButton.Visible = open && !box.Bool("done");
            dashButton.Visible = open;
            closeButton.Visible = open;
            for (int i = 0; i < spacers.Count; i++) spacers[i].Visible = i == 0 ? shortButton.Visible : open;
            dashButton.Text = pack.Ship == ShipState.Held ? "Open Ship screen" : "Open order";

            var (text, enabled, back, fore) = MainButtonState();
            mainButton.Text = text;
            // Kept enabled so the colors stay readable; MainAction ignores taps that do nothing.
            mainButton.Cursor = enabled ? Cursors.Hand : Cursors.Default;
            mainButton.BackColor = back;
            mainButton.ForeColor = fore;
        }

        private (string, bool, Color, Color) MainButtonState()
        {
            var cyan = (Theme.CyanBg, Color.FromArgb(159, 215, 245));
            var box = pack.Box;
            if (box == null) return ("Scan a packing slip", false, cyan.Item1, cyan.Item2);
            var left = pack.Lines.Count(l => !pack.Checked.Contains(l.Str("id")));
            var rate = pack.Rate;
            var price = rate == null ? "" : $"{rate.Str("carrier")} ${rate.Num("amount"):0.00}";
            switch (pack.Ship)
            {
                case ShipState.Countdown: return ($"Stop (Esc) · buying {price} in {pack.SecondsLeft}s", true, Theme.WarnBg, Theme.Magenta);
                case ShipState.Quoting: return ("Checking postage…", false, cyan.Item1, cyan.Item2);
                case ShipState.Stopped: return rate != null ? ("Buy label · " + price, true, cyan.Item1, Color.White) : ("Check postage", true, cyan.Item1, Color.White);
                case ShipState.Buying: return ("Buying the label…", false, cyan.Item1, cyan.Item2);
                case ShipState.Printing: return ("Printing the label…", false, cyan.Item1, cyan.Item2);
                case ShipState.Printed: return ("Label printed · scan the next slip", false, Theme.GreenBg, Theme.Green);
                case ShipState.Failed: return ("Print label again", true, cyan.Item1, Color.White);
                case ShipState.Held:
                    if (pack.ShipReason == "over_max" && rate != null) return ("Buy anyway · " + price, true, Theme.WarnBg, Theme.Magenta);
                    if (pack.ShipReason == "has_label") return ("Print label again", true, cyan.Item1, Color.White);
                    if (pack.ShipReason == "short") return ("Packed short", false, Theme.NavOn, Theme.Muted);
                    if (pack.ShipReason == "error" || pack.ShipReason == "rates") return ("Try again", true, cyan.Item1, Color.White);
                    return ("Open Ship screen", true, cyan.Item1, Color.White);
            }
            if (pack.AllChecked) return box.Bool("done") ? ("Check postage", true, cyan.Item1, Color.White) : ("Saving…", false, cyan.Item1, cyan.Item2);
            return (left + " left to check", false, cyan.Item1, cyan.Item2);
        }

        private async Task MainAction()
        {
            var box = pack.Box;
            if (box == null) return;
            if (pack.Ship == ShipState.Quoting || pack.Ship == ShipState.Buying || pack.Ship == ShipState.Printing || pack.Ship == ShipState.Printed) return;
            switch (pack.Ship)
            {
                case ShipState.Countdown: pack.StopCountdown("Stopped. Press Buy label when it's ready."); return;
                case ShipState.Stopped:
                    if (pack.Rate != null) await pack.Buy(false); else await pack.Quote(auto: false);
                    return;
                case ShipState.Failed: await pack.Reprint(); return;
                case ShipState.Held:
                    if (pack.ShipReason == "over_max" && pack.Rate != null)
                    {
                        if (MessageBox.Show($"Buy {pack.Rate.Str("carrier")} for ${pack.Rate.Num("amount"):0.00}?", "Over the auto-buy limit", MessageBoxButtons.YesNo) == DialogResult.Yes)
                            await pack.Buy(true);
                        return;
                    }
                    if (pack.ShipReason == "has_label") { await pack.Reprint(); return; }
                    if (pack.ShipReason == "error" || pack.ShipReason == "rates") { await pack.Quote(auto: false); return; }
                    ShowDashboard("ship/" + box.Int("id"));
                    return;
            }
            if (pack.AllChecked && box.Bool("done")) await pack.Quote(auto: false);
        }

        private void RenderShipCard()
        {
            var s = station.Setup;
            var rate = pack.Rate;
            string head, body;
            switch (pack.Ship)
            {
                case ShipState.Countdown:
                    head = $"Buying in {pack.SecondsLeft}s";
                    body = $"{rate.Str("carrier")} · ${rate.Num("amount"):0.00}\nPrints on {Printer()}.\n\nPress Esc or scan anything to stop.";
                    break;
                case ShipState.Printed:
                    head = "Label printed";
                    body = $"Tracking {pack.Tracking}\nThe order is Shipped and the customer gets the tracking email.";
                    break;
                case ShipState.Printing:
                case ShipState.Buying:
                case ShipState.Quoting:
                case ShipState.Stopped:
                case ShipState.Held:
                case ShipState.Failed:
                    head = pack.Ship == ShipState.Held ? "Not bought automatically" : pack.Ship == ShipState.Failed ? "Didn't print" : "Shipping label";
                    body = pack.ShipMessage + (rate != null && pack.Ship != ShipState.Printing && pack.Ship != ShipState.Buying ? $"\n\n{rate.Str("carrier")} · ${rate.Num("amount"):0.00}" : "");
                    break;
                default:
                    head = "When everything is checked";
                    body = s.Bool("auto_ship")
                        ? $"The label the customer picked (or the cheapest) is bought after an {Pack.CountdownSeconds}-second countdown and prints on {Printer()}.\n\nIt asks first if postage is over ${s.Num("auto_ship_max"):0.00}, the US address doesn't verify, or an international box has no item value for customs."
                        : "Auto-buy is off. Switch it on under Print station › Auto-buy labels on the site, or buy the label on the Ship screen.";
                    break;
            }
            shipCard.Set(head, body, pack.Ship == ShipState.Held || pack.Ship == ShipState.Failed ? Theme.WarnBg : pack.Ship == ShipState.Printed ? Theme.GreenBg : Theme.Card);
        }

        private string Printer() { var p = station.Setup.Str("label_printer"); return p == "" ? "the label printer" : p; }

        private void RenderToday()
        {
            var rows = pack.PackedToday.Take(14).Select(r =>
            {
                var at = DateTimeOffset.FromUnixTimeSeconds(r.Int("at")).ToLocalTime().ToString("h:mm");
                var state = r.Str("short") != "" ? "packed short" : r.Bool("done") ? "packed" : $"{r.Int("checked")} checked";
                return $"{at}   #{r.Str("number")} {r.Str("customer")} · {state}";
            });
            today.Set("Packed today", pack.PackedToday.Count == 0 ? "Nothing yet." : string.Join("\n", rows), Theme.Card);
        }

        /* ---------- Tray ---------- */

        private void BuildTray()
        {
            var menu = new ContextMenuStrip();
            menu.Items.Add(trayStatus);
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Open YeffoPrint Station", null, (s, e) => ShowWindow());
            menu.Items.Add("Check now", null, (s, e) => _ = station.CheckNow());
            trayPause.Click += (s, e) => TogglePause();
            menu.Items.Add(trayPause);
            menu.Items.Add("Open Print station page", null, (s, e) => ShowDashboard("print-station"));
            menu.Items.Add("Open log", null, (s, e) => { try { Process.Start("notepad.exe", "\"" + Log.PathName + "\""); } catch { } });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("Quit", null, (s, e) => Quit());
            tray.ContextMenuStrip = menu;
            tray.Icon = iconOff;
            tray.Text = "YeffoPrint Station";
            tray.Visible = true;
            tray.DoubleClick += (s, e) => ShowWindow();
        }

        private void TogglePause()
        {
            station.Paused = !station.Paused;
            trayPause.Text = station.Paused ? "Resume printing" : "Pause printing";
            Log.Info(station.Paused ? "Paused." : "Resumed.");
            RenderStatus();
        }

        private static Icon TrayIcon(Color color)
        {
            using (var bmp = new Bitmap(16, 16))
            {
                using (var g = Graphics.FromImage(bmp))
                {
                    g.SmoothingMode = SmoothingMode.AntiAlias;
                    g.Clear(Color.Transparent);
                    using (var b = new SolidBrush(color)) g.FillEllipse(b, 1, 1, 14, 14);
                    using (var f = new Font("Segoe UI", 7, FontStyle.Bold)) g.DrawString("Y", f, Brushes.White, 2.5f, 1.5f);
                }
                return Icon.FromHandle(bmp.GetHicon());
            }
        }

        /* ---------- Updates ---------- */

        private async Task MaybeUpdate(bool force = false)
        {
            if (pendingUpdate == null) return;
            // Never in the middle of a box.
            if (!force && (pack.InProgress || pack.Ship == ShipState.Countdown || pack.Ship == ShipState.Buying || pack.Ship == ShipState.Printing))
            {
                Log.Info($"Version {pendingUpdate.Version} is ready; installing after this box.");
                pack.Changed += AfterBox;
                return;
            }
            var info = pendingUpdate;
            pendingUpdate = null;
            if (await Updater.Apply(site, info)) Quit();
        }

        private void AfterBox()
        {
            if (pendingUpdate == null || pack.InProgress || pack.Ship == ShipState.Countdown || pack.Ship == ShipState.Buying || pack.Ship == ShipState.Printing) return;
            pack.Changed -= AfterBox;
            Ui(() => _ = MaybeUpdate());
        }

        /* ---------- Helpers ---------- */

        private static void Open(string url)
        {
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
        }

        private string Prompt(string caption, string text)
        {
            using (var f = new Form { Text = caption, Width = 520, Height = 220, StartPosition = FormStartPosition.CenterParent, BackColor = Theme.Card, ForeColor = Theme.Text, FormBorderStyle = FormBorderStyle.FixedDialog, MinimizeBox = false, MaximizeBox = false })
            {
                var l = new Label { Text = text, Left = 16, Top = 14, Width = 470, Height = 44, Font = Theme.Body };
                var t = new TextBox { Left = 16, Top = 64, Width = 470, Font = Theme.Body };
                var ok = new FlatButton("Save", Theme.CyanBg, Color.White) { Left = 296, Top = 108, Width = 90, DialogResult = DialogResult.OK };
                var cancel = new FlatButton("Cancel", Theme.NavOn, Theme.Text) { Left = 396, Top = 108, Width = 90, DialogResult = DialogResult.Cancel };
                f.Controls.AddRange(new Control[] { l, t, ok, cancel });
                f.AcceptButton = ok;
                f.CancelButton = cancel;
                return f.ShowDialog(this) == DialogResult.OK ? t.Text : null;
            }
        }
    }

    /// <summary>A dark card with a small caps heading and wrapped body text.</summary>
    internal sealed class InfoCard : Control
    {
        public string Head = "", Body = "";
        public Font BodyFont = Theme.Body;

        public InfoCard()
        {
            DoubleBuffered = true;
            BackColor = Theme.Card;
            SetStyle(ControlStyles.ResizeRedraw, true);
        }

        public void Set(string head, string body, Color back)
        {
            if (head == Head && body == Body && back == BackColor) return;
            Head = head;
            Body = body;
            BackColor = back;
            Invalidate();
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
            using (var muted = new SolidBrush(Theme.Muted))
            using (var text = new SolidBrush(Theme.Text))
            {
                g.DrawString(Head.ToUpperInvariant(), Theme.SmallBold, muted, 16, 16);
                g.DrawString(Body, BodyFont, text, new RectangleF(16, 42, Width - 32, Height - 52));
            }
        }
    }

    /// <summary>The box's checklist: one row per label line, other item and the slip. Click a row to tick it.</summary>
    internal sealed class ItemList : Control
    {
        private readonly Pack pack;
        private const int RowH = 66, Top0 = 46;

        public ItemList(Pack pack)
        {
            this.pack = pack;
            DoubleBuffered = true;
            BackColor = Theme.Card;
            Cursor = Cursors.Hand;
            SetStyle(ControlStyles.ResizeRedraw, true);
        }

        protected override async void OnMouseClick(MouseEventArgs e)
        {
            base.OnMouseClick(e);
            int i = (e.Y - Top0) / RowH;
            var lines = pack.Lines;
            if (e.Y >= Top0 && i >= 0 && i < lines.Count) await pack.Toggle(lines[i].Str("id"));
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            var g = e.Graphics;
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.ClearTypeGridFit;
            int w = Width;
            var lines = pack.Lines;
            if (pack.Box == null)
            {
                using (var f = Theme.F(16f, FontStyle.Bold))
                using (var c = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
                {
                    g.DrawString("Scan a packing slip", f, new SolidBrush(Theme.Text), new RectangleF(0, 0, w, Height - 40), c);
                    using (var small = Theme.F(10.5f))
                        g.DrawString("or type an order number in the box above", small, new SolidBrush(Theme.Muted), new RectangleF(0, 40, w, Height - 40), c);
                }
                return;
            }

            int done = lines.Count(l => pack.Checked.Contains(l.Str("id")));
            using (var muted = new SolidBrush(Theme.Muted))
            using (var text = new SolidBrush(Theme.Text))
            {
                g.DrawString("Scan each panel header. Tap items that have no code.", Theme.Small, muted, 0, 4);
                var count = $"{done} of {lines.Count} checked";
                var sz = g.MeasureString(count, Theme.BodyBold);
                g.DrawString(count, Theme.BodyBold, text, w - sz.Width, 2);
                using (var track = new SolidBrush(Theme.Line)) g.FillRectangle(track, 0, 30, w, 7);
                using (var fill = new SolidBrush(Theme.Green)) g.FillRectangle(fill, 0, 30, lines.Count == 0 ? 0 : w * done / lines.Count, 7);

                for (int i = 0; i < lines.Count; i++)
                {
                    var l = lines[i];
                    int y = Top0 + i * RowH;
                    if (y > Height) break;
                    bool on = pack.Checked.Contains(l.Str("id"));
                    var kind = l.Str("kind");

                    // Check circle.
                    var circle = new Rectangle(0, y + 19, 26, 26);
                    if (on)
                    {
                        using (var b = new SolidBrush(Theme.Green)) g.FillEllipse(b, circle);
                        using (var p = new Pen(Color.FromArgb(8, 20, 13), 2.4f)) g.DrawLines(p, new[] { new Point(7, y + 32), new Point(12, y + 37), new Point(20, y + 27) });
                    }
                    else
                    {
                        using (var p = new Pen(Color.FromArgb(74, 83, 115), 2f) { DashStyle = DashStyle.Dash }) g.DrawEllipse(p, circle);
                    }

                    // Chip.
                    var chip = new Rectangle(40, y + 12, 120, 42);
                    var chipColor = kind == "label" ? Color.FromArgb(28, 35, 80) : kind == "slip" ? Theme.Magenta : Color.FromArgb(38, 43, 56);
                    using (var b = new SolidBrush(chipColor)) g.FillRectangle(b, chip);
                    var chipText = kind == "label" ? (l.Str("material") == "" ? "LABELS" : l.Str("material").ToUpperInvariant()) : kind == "slip" ? "SLIP" : "ITEM";
                    g.DrawString(chipText, Theme.SmallBold, Brushes.White, new RectangleF(chip.X + 6, chip.Y + 5, chip.Width - 10, 18));
                    if (l.Str("tag") != "")
                        using (var pink = new SolidBrush(Color.FromArgb(255, 143, 207))) g.DrawString(l.Str("tag"), Theme.Small, pink, chip.X + 6, chip.Y + 21);

                    // Title and detail.
                    float right = w - 290;
                    g.DrawString(l.Str("title"), Theme.BodyBold, text, new RectangleF(176, y + 12, right - 176, 22), new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap });
                    var order = pack.Box.List("orders").FirstOrDefault(o => o.Int("id") == l.Int("order_id"));
                    var detail = l.Str("detail") + (order != null && order.Bool("addon") ? " · add-on #" + order.Str("number") : "");
                    g.DrawString(detail, Theme.Small, muted, new RectangleF(176, y + 34, right - 176, 20), new StringFormat { Trimming = StringTrimming.EllipsisCharacter, FormatFlags = StringFormatFlags.NoWrap });

                    // Quantity.
                    var unit = kind == "label" ? (l.Int("quantity") == 1 ? "label" : "labels") : "";
                    g.DrawString((l.Int("quantity") + " " + unit).Trim(), Theme.Body, text, w - 280, y + 22);

                    // Status tag.
                    pack.How.TryGetValue(l.Str("id"), out var how);
                    var sheets = !on && kind == "label" ? pack.SheetProgress(l) : "";
                    var tag = on ? (how ?? "CHECKED") : kind == "label" ? (sheets != "" ? sheets : "WAITING") : "TAP TO CHECK";
                    var tagRect = new Rectangle(w - 140, y + 20, 140, 26);
                    if (on)
                    {
                        using (var b = new SolidBrush(how == "TAPPED" ? Color.FromArgb(18, 48, 77) : Theme.GreenBg)) g.FillRectangle(b, tagRect);
                    }
                    else
                    {
                        using (var p = new Pen(Theme.Yellow) { DashStyle = DashStyle.Dash }) g.DrawRectangle(p, tagRect);
                    }
                    using (var c = new StringFormat { Alignment = StringAlignment.Center, LineAlignment = StringAlignment.Center })
                    using (var b = new SolidBrush(on ? (how == "TAPPED" ? Color.FromArgb(108, 200, 255) : Theme.Green) : Theme.Yellow))
                        g.DrawString(tag, Theme.SmallBold, b, tagRect, c);

                    using (var p = new Pen(Theme.Line)) g.DrawLine(p, 0, y + RowH - 1, w, y + RowH - 1);
                }
            }
        }
    }
}
