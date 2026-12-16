using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Management;
using System.Reflection;
using System.Threading;
using System.Windows.Forms;

namespace YeffoPrintStation
{
    internal static class App
    {
        public static readonly string Version = Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
        public static string ExePath => Assembly.GetExecutingAssembly().Location;
        public static string Dir => Path.GetDirectoryName(ExePath);
        public static string WorkDir => Path.Combine(Dir, "work");
    }

    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            // WebView2 (Print tab) DLLs live inside the exe.
            Embedded.Hook();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            if (args.Contains("--after-update")) Updater.CleanUp();

            // One station per computer. The PowerShell station (1.x) uses the
            // same mutex name, so it's stopped first, never run beside this.
            StopPowerShellStation();
            using (var mutex = new Mutex(false, @"Local\YeffoPrintStation"))
            {
                bool mine;
                try { mine = mutex.WaitOne(30000); }
                catch (AbandonedMutexException) { mine = true; }
                if (!mine)
                {
                    BringOtherToFront();
                    return;
                }

                var config = Config.Load();
                if (!config.Ready)
                {
                    using (var setup = new SetupForm(config))
                    {
                        if (setup.ShowDialog() != DialogResult.OK) return;
                    }
                }

                Log.Info($"YeffoPrint Station {App.Version} starting on {Environment.MachineName}.");
                try
                {
                    Application.Run(new MainForm(config, startHidden: args.Contains("--tray")));
                }
                catch (Exception e)
                {
                    Log.Error("Crashed: " + e);
                    MessageBox.Show("YeffoPrint Station stopped: " + e.Message, "YeffoPrint Station");
                }
                finally
                {
                    try { mutex.ReleaseMutex(); } catch { }
                }
            }
        }

        /// <summary>Stops YeffoPrint-Station.ps1 (and the old packing slip script) if one is running.</summary>
        private static void StopPowerShellStation()
        {
            try
            {
                using (var q = new ManagementObjectSearcher("SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name = 'powershell.exe' OR Name = 'pwsh.exe'"))
                {
                    foreach (ManagementObject o in q.Get())
                    {
                        var cmd = Convert.ToString(o["CommandLine"]) ?? "";
                        if (cmd.IndexOf("YeffoPrint-Station.ps1", StringComparison.OrdinalIgnoreCase) < 0 &&
                            cmd.IndexOf("YeffoPrint-PackingSlips.ps1", StringComparison.OrdinalIgnoreCase) < 0) continue;
                        try
                        {
                            Process.GetProcessById(Convert.ToInt32(o["ProcessId"])).Kill();
                            Log.Info("Stopped the PowerShell station script (the app does its work now).");
                        }
                        catch { }
                    }
                }
            }
            catch { }
        }

        private static void BringOtherToFront()
        {
            try
            {
                var me = Process.GetCurrentProcess();
                foreach (var p in Process.GetProcessesByName(me.ProcessName).Where(p => p.Id != me.Id))
                {
                    // The running copy shows itself when it gets this message.
                    NativeMethods.PostMessage((IntPtr)NativeMethods.HWND_BROADCAST, NativeMethods.WM_SHOWSTATION, IntPtr.Zero, IntPtr.Zero);
                    break;
                }
            }
            catch { }
        }
    }

    internal static class NativeMethods
    {
        public const int HWND_BROADCAST = 0xffff;
        public static readonly int WM_SHOWSTATION = Register("YeffoPrintStationShow");

        private static int Register(string name)
        {
            try { return RegisterWindowMessage(name); } catch { return -1; }
        }

        [System.Runtime.InteropServices.DllImport("user32", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
        public static extern int RegisterWindowMessage(string message);

        [System.Runtime.InteropServices.DllImport("user32")]
        public static extern bool PostMessage(IntPtr hwnd, int msg, IntPtr wparam, IntPtr lparam);
    }
}
