using System;
using System.ComponentModel;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Windows.Forms;

namespace YeffoPrintStation
{
    /// <summary>
    /// Opens a 3D print file from the 3D Print tab in Bambu Studio (owner ask
    /// 2026-12-29: "do everything from there"). Slicing and sending to the
    /// printer still happen in Bambu Studio itself.
    /// </summary>
    internal static class BambuStudio
    {
        private const string Exe = "bambu-studio.exe";

        /// <summary>The program: a copy that's running now, else where its installer puts it. Null = ask Windows.</summary>
        internal static string Find()
        {
            foreach (var p in Process.GetProcessesByName("bambu-studio"))
            {
                using (p)
                {
                    try { return p.MainModule.FileName; } catch (Exception) { /* started as administrator */ }
                }
            }
            return new[] { "ProgramW6432", "ProgramFiles", "LOCALAPPDATA" }
                .Select(Environment.GetEnvironmentVariable)
                .Where(dir => !string.IsNullOrEmpty(dir))
                .Select(dir => Path.Combine(dir, "Bambu Studio", Exe))
                .FirstOrDefault(File.Exists);
        }

        public static void Open(string file)
        {
            try
            {
                var exe = Find();
                Process.Start(exe != null
                    ? new ProcessStartInfo(exe, "\"" + file + "\"") { UseShellExecute = false, WorkingDirectory = Path.GetDirectoryName(exe) }
                    : new ProcessStartInfo(file) { UseShellExecute = true });
                Log.Info("Opened " + Path.GetFileName(file) + (exe != null ? " in Bambu Studio" : " with the program Windows picked"));
            }
            catch (Exception e) when (e is Win32Exception || e is InvalidOperationException || e is IOException)
            {
                Log.Warn("Couldn't open " + file + ": " + e.Message);
                try { Process.Start("explorer.exe", "/select,\"" + file + "\""); } catch (Win32Exception) { }
                MessageBox.Show("Bambu Studio didn't open by itself. The file is saved here:\n\n" + file + "\n\nOpen it in Bambu Studio.", "3D print file", MessageBoxButtons.OK, MessageBoxIcon.Information);
            }
        }
    }
}
