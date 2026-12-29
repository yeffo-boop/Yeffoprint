using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Reflection;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace YeffoPrintStation
{
    /// <summary>
    /// The Print tab: the dashboard (Print runs, order pages, Ship screen)
    /// inside the app, so picking orders and sending sheets to VersaWorks
    /// needs no browser (direct request 2026-12-16: "Can I choose orders to
    /// actually print from this app? Would like to limit my need to open a
    /// browser"). It's the real dashboard in Microsoft's WebView2 (the Edge
    /// engine Windows 10 and 11 already have), so sheets are drawn by the
    /// same label-print.js as everywhere else. Sign-in is kept in
    /// WebView2Data next to the app (the dashboard stays signed in 90 days).
    /// </summary>
    internal sealed class DashboardView : UserControl
    {
        private readonly Site site;
        private readonly Panel bar = new Panel { Dock = DockStyle.Top, Height = 48, Padding = new Padding(0, 0, 0, 8), BackColor = Theme.Bg };
        private readonly Panel host = new Panel { Dock = DockStyle.Fill, BackColor = Theme.Card };
        private readonly Label message = new Label { Dock = DockStyle.Fill, ForeColor = Theme.Text, Font = Theme.Body, TextAlign = ContentAlignment.MiddleCenter, Text = "Loading the dashboard…" };
        private WebView2 web;
        private CoreWebView2Environment env;
        private Task starting;
        private string pending;
        private readonly FlowLayoutPanel flow = new FlowLayoutPanel { Dock = DockStyle.Fill, BackColor = Theme.Bg, WrapContents = false };
        private bool? threeD;

        /// <summary>A .3mf is saved and Bambu Studio should show it.</summary>
        public Action<string> OpenPrintFile = BambuStudio.Open;

        public DashboardView(Site site)
        {
            this.site = site;
            BackColor = Theme.Bg;
            Dock = DockStyle.Fill;

            bar.Controls.Add(flow);
            host.Controls.Add(message);
            Controls.Add(host);
            Controls.Add(bar);
            SetShortcuts(false);
        }

        /// <summary>The row of shortcuts on top: the 3D Print tab has its own.</summary>
        public void SetShortcuts(bool forThreeD)
        {
            if (threeD == forThreeD) return;
            threeD = forThreeD;
            var middle = forThreeD
                ? new (string text, Action go)[]
                {
                    ("3D prints", () => Go("print-3d")),
                    ("Filament", () => Go("filament")),
                    ("Reorder list", () => Go("filament/reorder")),
                }
                : new (string text, Action go)[]
                {
                    ("Print runs", () => Go("print-runs")),
                    ("Board", () => Go("production")),
                    ("All orders", () => Go("order-history")),
                };
            var buttons = new List<(string text, Action go)> { ("‹ Back", () => { if (web?.CoreWebView2?.CanGoBack == true) web.CoreWebView2.GoBack(); }) };
            buttons.AddRange(middle);
            buttons.Add(("Reload", () => web?.CoreWebView2?.Reload()));
            buttons.Add(("Open in browser", () => Open(web?.Source?.ToString() ?? site.Dashboard("print-runs"))));

            flow.SuspendLayout();
            while (flow.Controls.Count > 0) flow.Controls[0].Dispose();
            foreach (var (text, go) in buttons)
            {
                var b = new FlatButton(text, Theme.NavOn, Theme.Text) { Width = text.Length > 10 ? 160 : 120, Height = 38, Margin = new Padding(0, 0, 10, 0), Font = Theme.Body };
                b.Click += (s, e) => go();
                flow.Controls.Add(b);
            }
            flow.ResumeLayout();
        }

        /// <summary>Shows a dashboard route ("print-runs", "ship/123", "order/123").</summary>
        public void Go(string route)
        {
            pending = site.Dashboard(route);
            if (web?.CoreWebView2 != null)
            {
                web.CoreWebView2.Navigate(pending);
                pending = null;
                return;
            }
            if (starting == null) starting = Start();
        }

        private async Task Start()
        {
            try
            {
                var dataDir = Path.Combine(App.Dir, "WebView2Data");
                Directory.CreateDirectory(dataDir);
                Embedded.PrepareWebView2Loader();
                env = await CoreWebView2Environment.CreateAsync(null, dataDir);
                web = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Theme.Bg };
                host.Controls.Add(web);
                web.BringToFront();
                await web.EnsureCoreWebView2Async(env);
                Wire(web.CoreWebView2);
                message.Visible = false;
                if (pending != null) { web.CoreWebView2.Navigate(pending); pending = null; }
            }
            catch (Exception e)
            {
                Log.Error("Print tab couldn't start: " + e.Message);
                starting = null;
                web?.Dispose();
                web = null;
                message.Text = "The Print tab needs Microsoft Edge WebView2, which comes with Windows 11 and most Windows 10 PCs.\n\n" +
                               "Install it from go.microsoft.com/fwlink/p/?LinkId=2124703 (the Evergreen Bootstrapper), then open this tab again.\n\n" +
                               "(" + e.Message + ")";
                message.Visible = true;
            }
        }

        private void Wire(CoreWebView2 core)
        {
            core.Settings.IsStatusBarEnabled = false;
            core.Settings.AreDevToolsEnabled = true;
            // The dashboard's print file button says "Open in Bambu Studio" here (next/vault.js).
            if (!core.Settings.UserAgent.Contains("YeffoStation/")) core.Settings.UserAgent += " YeffoStation/" + App.Version;
            // A print file takes a few seconds to build, so by then the browser no longer counts the click.
            core.PermissionRequested += (s, e) =>
            {
                if (e.PermissionKind == CoreWebView2PermissionKind.MultipleAutomaticDownloads && IsOurs(e.Uri)) e.State = CoreWebView2PermissionState.Allow;
            };
            core.DownloadStarting += (s, e) =>
            {
                // Everything goes to Downloads as usual; a 3D print file made by the site then opens by itself.
                var path = e.ResultFilePath;
                if (!path.EndsWith(".3mf", StringComparison.OrdinalIgnoreCase)) return;
                e.Handled = true; // No download bubble.
                var download = e.DownloadOperation;
                download.StateChanged += (a, b) =>
                {
                    if (download.State == CoreWebView2DownloadState.Completed) OpenPrintFile(download.ResultFilePath);
                    else if (download.State == CoreWebView2DownloadState.Interrupted) Log.Warn("3D print file wasn't saved: " + download.InterruptReason);
                };
            };
            // Pop-outs on our own site (production view, label PDFs) open in
            // an app window; anything else opens in the normal browser.
            core.NewWindowRequested += async (s, e) =>
            {
                if (!IsOurs(e.Uri))
                {
                    e.Handled = true;
                    Open(e.Uri);
                    return;
                }
                var deferral = e.GetDeferral();
                try
                {
                    var popup = new PopupWindow();
                    popup.Show(FindForm());
                    await popup.Web.EnsureCoreWebView2Async(env);
                    Wire(popup.Web.CoreWebView2);
                    popup.Web.CoreWebView2.DocumentTitleChanged += (a, b) => popup.Text = popup.Web.CoreWebView2.DocumentTitle;
                    popup.Web.CoreWebView2.WindowCloseRequested += (a, b) => popup.Close();
                    e.NewWindow = popup.Web.CoreWebView2;
                    e.Handled = true;
                }
                catch (Exception ex)
                {
                    Log.Warn("Pop-out failed: " + ex.Message);
                }
                finally
                {
                    deferral.Complete();
                }
            };
            core.NavigationStarting += (s, e) =>
            {
                if (!IsOurs(e.Uri) && !e.Uri.StartsWith("about:", StringComparison.Ordinal) && !e.Uri.StartsWith("data:", StringComparison.Ordinal) && !e.Uri.StartsWith("blob:", StringComparison.Ordinal))
                {
                    e.Cancel = true;
                    Open(e.Uri);
                }
            };
        }

        private bool IsOurs(string url)
        {
            try
            {
                var u = new Uri(url);
                var root = new Uri(site.Root);
                return string.Equals(u.Host, root.Host, StringComparison.OrdinalIgnoreCase) || u.Host.EndsWith("." + root.Host, StringComparison.OrdinalIgnoreCase)
                       || u.Scheme == "blob" || u.Scheme == "data";
            }
            catch { return false; }
        }

        private static void Open(string url)
        {
            try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); } catch { }
        }

        private sealed class PopupWindow : Form
        {
            public readonly WebView2 Web = new WebView2 { Dock = DockStyle.Fill };

            public PopupWindow()
            {
                Text = "YeffoPrint";
                Size = new Size(980, 860);
                StartPosition = FormStartPosition.CenterParent;
                BackColor = Theme.Bg;
                try { Icon = Icon.ExtractAssociatedIcon(App.ExePath); } catch { }
                Controls.Add(Web);
            }
        }
    }

    /// <summary>
    /// Loads the WebView2 DLLs from inside the exe, so the app stays one
    /// file to download and update.
    /// </summary>
    internal static class Embedded
    {
        public static void Hook()
        {
            AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
            {
                var name = new AssemblyName(e.Name).Name + ".dll";
                using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("embed." + name))
                {
                    if (stream == null) return null;
                    var bytes = new byte[stream.Length];
                    stream.Read(bytes, 0, bytes.Length);
                    return Assembly.Load(bytes);
                }
            };
        }

        /// <summary>WebView2Loader.dll is native, so it goes on disk (WebView2Bin next to the app).</summary>
        public static void PrepareWebView2Loader()
        {
            var arch = Environment.Is64BitProcess ? "x64" : "x86";
            var dir = Path.Combine(App.Dir, "WebView2Bin", arch);
            var file = Path.Combine(dir, "WebView2Loader.dll");
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("embed." + arch + ".WebView2Loader.dll"))
            {
                if (stream == null) return;
                var bytes = new byte[stream.Length];
                stream.Read(bytes, 0, bytes.Length);
                Directory.CreateDirectory(dir);
                if (!File.Exists(file) || new FileInfo(file).Length != bytes.Length)
                {
                    try { File.WriteAllBytes(file, bytes); } catch (IOException) { /* in use by a running copy: same file */ }
                }
            }
            CoreWebView2Environment.SetLoaderDllFolderPath(dir);
        }
    }
}
