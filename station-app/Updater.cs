using System;
using System.Diagnostics;
using System.IO;
using System.Threading.Tasks;

namespace YeffoPrintStation
{
    internal sealed class UpdateInfo
    {
        public string Version = "";
        public string Url = "";
    }

    /// <summary>
    /// Self-update: the site's /station/app names the version it expects and
    /// its download (a GitHub release). A running exe can be renamed but not
    /// overwritten, so the new one goes in beside it, the old one becomes
    /// .old, and the new one starts and deletes it.
    /// </summary>
    internal static class Updater
    {
        public static bool IsNewer(string remote, string local)
        {
            return Version.TryParse(remote, out var r) && Version.TryParse(local, out var l) && r > l;
        }

        public static async Task<UpdateInfo> Check(Site site)
        {
            try
            {
                var d = await site.Get("station/app").ConfigureAwait(false);
                var info = new UpdateInfo { Version = d.Str("version"), Url = d.Str("url") };
                if (info.Url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) && IsNewer(info.Version, App.Version))
                    return info;
            }
            catch (Exception e)
            {
                Log.Warn("Update check failed: " + e.Message);
            }
            return null;
        }

        /// <summary>Downloads and swaps in the new exe. True when the caller should exit (the new one is starting).</summary>
        public static async Task<bool> Apply(Site site, UpdateInfo info)
        {
            var exe = App.ExePath;
            var fresh = exe + ".new";
            try
            {
                await site.Download(info.Url, fresh, signed: false).ConfigureAwait(false);
                var head = new byte[2];
                using (var fs = File.OpenRead(fresh)) fs.Read(head, 0, 2);
                if (head[0] != 'M' || head[1] != 'Z' || new FileInfo(fresh).Length < 50 * 1024)
                    throw new Exception("the download isn't a Windows program");
                var old = exe + ".old";
                if (File.Exists(old)) File.Delete(old);
                File.Move(exe, old);
                File.Move(fresh, exe);
                try { new FileInfo(exe).Attributes &= ~FileAttributes.ReadOnly; } catch { }
                Log.Info($"Updated to {info.Version}, restarting.");
                Process.Start(new ProcessStartInfo(exe, "--after-update") { UseShellExecute = false, WorkingDirectory = App.Dir });
                return true;
            }
            catch (Exception e)
            {
                Log.Error("Update failed: " + e.Message);
                try { if (File.Exists(fresh)) File.Delete(fresh); } catch { }
                try { if (!File.Exists(exe) && File.Exists(exe + ".old")) File.Move(exe + ".old", exe); } catch { }
                return false;
            }
        }

        /// <summary>Removes the previous exe left by an update.</summary>
        public static void CleanUp()
        {
            for (int i = 0; i < 10; i++)
            {
                try
                {
                    var old = App.ExePath + ".old";
                    if (File.Exists(old)) File.Delete(old);
                    return;
                }
                catch { System.Threading.Thread.Sleep(500); }
            }
        }
    }
}
