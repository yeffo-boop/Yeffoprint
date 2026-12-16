using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Threading;
using System.Threading.Tasks;

namespace YeffoPrintStation
{
    internal sealed class SiteException : Exception
    {
        public int Status { get; }
        public string Code { get; }
        public SiteException(string message, int status, string code = "") : base(message) { Status = status; Code = code; }
    }

    /// <summary>yeffodesign.com REST calls, signed with the station key (X-YP-Station-Key).</summary>
    internal sealed class Site
    {
        private readonly HttpClient http;
        public string Root { get; }
        public string Api => Root + "/wp-json/yeffoprint-core/v1/";

        static Site()
        {
            ServicePointManager.SecurityProtocol |= SecurityProtocolType.Tls12;
        }

        public Site(Config config)
        {
            Root = config.Site.TrimEnd('/');
            http = new HttpClient(new HttpClientHandler { AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate })
            {
                Timeout = TimeSpan.FromMinutes(10),
            };
            http.DefaultRequestHeaders.Add("X-YP-Station-Key", config.Key);
            http.DefaultRequestHeaders.Add("X-YP-Station-Version", App.Version);
            http.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("YeffoPrintStation", App.Version));
        }

        /// <summary>The dashboard page for a hash route, e.g. "ship/123".</summary>
        public string Dashboard(string route) => Root + "/wp-admin/admin.php?page=yeffoprint-next#/" + route;

        public Task<Dictionary<string, object>> Get(string path, int timeoutSeconds = 30, CancellationToken ct = default) => Send(HttpMethod.Get, path, null, timeoutSeconds, ct);

        public Task<Dictionary<string, object>> Post(string path, object body, int timeoutSeconds = 60, CancellationToken ct = default) => Send(HttpMethod.Post, path, body, timeoutSeconds, ct);

        private async Task<Dictionary<string, object>> Send(HttpMethod method, string path, object body, int timeoutSeconds, CancellationToken ct)
        {
            using (var cts = CancellationTokenSource.CreateLinkedTokenSource(ct))
            {
                cts.CancelAfter(TimeSpan.FromSeconds(timeoutSeconds));
                var req = new HttpRequestMessage(method, Api + path);
                if (body != null)
                    req.Content = new StringContent(Json.Write(body), Encoding.UTF8, "application/json");
                HttpResponseMessage res;
                try
                {
                    res = await http.SendAsync(req, cts.Token).ConfigureAwait(false);
                }
                catch (TaskCanceledException)
                {
                    throw new SiteException("The site took too long to answer.", 0);
                }
                catch (HttpRequestException e)
                {
                    throw new SiteException("Can't reach the site: " + (e.InnerException?.Message ?? e.Message), 0);
                }
                using (res)
                {
                    var text = await res.Content.ReadAsStringAsync().ConfigureAwait(false);
                    Dictionary<string, object> data;
                    try { data = Json.Parse(text); }
                    catch { data = new Dictionary<string, object>(); }
                    if (!res.IsSuccessStatusCode)
                    {
                        var status = (int)res.StatusCode;
                        var message = data.Str("message");
                        if (status == 401) message = "The station key was replaced. Open Settings here and paste the new install line's key, or run the install line again.";
                        if (message == "") message = $"The site answered {status}.";
                        throw new SiteException(message, status, data.Str("code"));
                    }
                    return data;
                }
            }
        }

        /// <summary>Downloads a file to disk (label PDFs, sheets, app updates).</summary>
        public async Task Download(string urlOrPath, string file, bool signed = true, CancellationToken ct = default)
        {
            var url = urlOrPath.StartsWith("http", StringComparison.OrdinalIgnoreCase) ? urlOrPath : Api + urlOrPath;
            HttpResponseMessage res;
            if (signed)
            {
                res = await http.GetAsync(url, HttpCompletionOption.ResponseHeadersRead, ct).ConfigureAwait(false);
            }
            else
            {
                using (var plain = new HttpClient { Timeout = TimeSpan.FromMinutes(10) })
                {
                    plain.DefaultRequestHeaders.UserAgent.Add(new ProductInfoHeaderValue("YeffoPrintStation", App.Version));
                    var r = await plain.GetAsync(url, ct).ConfigureAwait(false);
                    await Save(r, file).ConfigureAwait(false);
                    return;
                }
            }
            await Save(res, file).ConfigureAwait(false);
        }

        private static async Task Save(HttpResponseMessage res, string file)
        {
            using (res)
            {
                if (!res.IsSuccessStatusCode)
                    throw new SiteException($"Download failed ({(int)res.StatusCode}).", (int)res.StatusCode);
                using (var src = await res.Content.ReadAsStreamAsync().ConfigureAwait(false))
                using (var dst = File.Create(file))
                    await src.CopyToAsync(dst).ConfigureAwait(false);
            }
        }
    }
}
