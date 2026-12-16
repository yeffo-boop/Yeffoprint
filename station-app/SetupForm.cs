using System;
using System.Drawing;
using System.Windows.Forms;

namespace YeffoPrintStation
{
    /// <summary>First run without station.json: paste the site and station key (the install line normally writes them).</summary>
    internal sealed class SetupForm : Form
    {
        private readonly Config config;
        private readonly TextBox siteBox = new TextBox { Left = 20, Top = 70, Width = 460, Text = "https://yeffodesign.com" };
        private readonly TextBox keyBox = new TextBox { Left = 20, Top = 130, Width = 460, UseSystemPasswordChar = true };

        public SetupForm(Config config)
        {
            this.config = config;
            Text = "Set up YeffoPrint Station";
            Width = 520;
            Height = 260;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            Font = new Font("Segoe UI", 10f);
            if (config.Site != "") siteBox.Text = config.Site;
            var intro = new Label { Left = 20, Top = 12, Width = 470, Height = 34, Text = "Make a station key on the site's Print station page (Set up the print computer), then paste it here." };
            var l1 = new Label { Left = 20, Top = 50, Width = 300, Text = "Site" };
            var l2 = new Label { Left = 20, Top = 110, Width = 300, Text = "Station key (starts with yps_)" };
            var ok = new Button { Text = "Save", Left = 300, Top = 170, Width = 85, DialogResult = DialogResult.None };
            var cancel = new Button { Text = "Cancel", Left = 395, Top = 170, Width = 85, DialogResult = DialogResult.Cancel };
            ok.Click += (s, e) =>
            {
                config.Site = siteBox.Text.Trim().TrimEnd('/');
                config.Key = keyBox.Text.Trim();
                if (!config.Ready)
                {
                    MessageBox.Show("The site must start with https:// and the key with yps_.", Text);
                    return;
                }
                try { config.Save(); } catch (Exception ex) { MessageBox.Show(ex.Message, Text); return; }
                DialogResult = DialogResult.OK;
            };
            Controls.AddRange(new Control[] { intro, l1, siteBox, l2, keyBox, ok, cancel });
            AcceptButton = ok;
            CancelButton = cancel;
        }
    }
}
