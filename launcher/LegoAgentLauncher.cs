using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;

namespace LegoAgent
{
    internal static class Program
    {
        private static Mutex singleInstance;

        [STAThread]
        private static void Main()
        {
            RefreshPath();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            bool createdNew;
            singleInstance = new Mutex(true, "LegoAgentCorpLauncher", out createdNew);
            if (!createdNew)
            {
                if (LauncherForm.Probe(LauncherForm.OfficeUrl))
                {
                    Process.Start(LauncherForm.OfficeUrl);
                }
                else
                {
                    MessageBox.Show(
                        "LegoAgent ya se está abriendo.",
                        "LegoAgent Corp",
                        MessageBoxButtons.OK,
                        MessageBoxIcon.Information);
                }
                return;
            }

            Application.Run(new LauncherForm());
            singleInstance.ReleaseMutex();
        }

        internal static void RefreshPath()
        {
            string machine = Environment.GetEnvironmentVariable("Path", EnvironmentVariableTarget.Machine) ?? "";
            string user = Environment.GetEnvironmentVariable("Path", EnvironmentVariableTarget.User) ?? "";
            string programFiles = Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles);
            string localAppData = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string node = Path.Combine(programFiles, "nodejs");
            string localNode = Path.Combine(localAppData, "Programs", "nodejs");
            Environment.SetEnvironmentVariable(
                "Path",
                machine + ";" + user + ";" + node + ";" + localNode,
                EnvironmentVariableTarget.Process);
        }
    }

    internal sealed class LauncherForm : Form
    {
        internal const string OfficeUrl = "http://localhost:3000";
        private const string BridgeUrl = "http://127.0.0.1:55212/api/health";
        private const string LlmUrl = "http://127.0.0.1:31415/v1/models";

        private readonly string root;
        private readonly Label statusLabel;
        private readonly Label llmLabel;
        private readonly Button enterButton;
        private readonly Button stopButton;
        private volatile bool busy;

        public LauncherForm()
        {
            root = Path.GetDirectoryName(Application.ExecutablePath) ?? Environment.CurrentDirectory;

            Text = "LegoAgent Corp";
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = true;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(480, 248);
            BackColor = Color.FromArgb(16, 18, 22);
            ForeColor = Color.FromArgb(244, 241, 232);
            Font = new Font("Segoe UI", 10f);

            var title = new Label();
            title.Text = "LegoAgent Corp";
            title.Font = new Font("Segoe UI", 18f, FontStyle.Bold);
            title.ForeColor = Color.FromArgb(244, 196, 48);
            title.AutoSize = true;
            title.Location = new Point(24, 18);
            title.BackColor = Color.Transparent;

            var subtitle = new Label();
            subtitle.Text = "Entra a la oficina. Esto enciende el puente y la aplicación.";
            subtitle.ForeColor = Color.FromArgb(186, 186, 178);
            subtitle.AutoSize = false;
            subtitle.Size = new Size(430, 22);
            subtitle.Location = new Point(26, 56);
            subtitle.BackColor = Color.Transparent;

            statusLabel = new Label();
            statusLabel.Text = "Preparando la oficina...";
            statusLabel.ForeColor = Color.White;
            statusLabel.AutoSize = false;
            statusLabel.Size = new Size(430, 58);
            statusLabel.Location = new Point(26, 88);
            statusLabel.BackColor = Color.Transparent;

            llmLabel = new Label();
            llmLabel.Text = "Comprobando FreeLLMAPI...";
            llmLabel.ForeColor = Color.FromArgb(160, 168, 160);
            llmLabel.AutoSize = false;
            llmLabel.Size = new Size(430, 22);
            llmLabel.Location = new Point(26, 150);
            llmLabel.BackColor = Color.Transparent;

            enterButton = new Button();
            enterButton.Text = "Entrar";
            enterButton.Enabled = false;
            enterButton.Size = new Size(150, 38);
            enterButton.Location = new Point(26, 188);
            enterButton.FlatStyle = FlatStyle.Flat;
            enterButton.BackColor = Color.FromArgb(244, 196, 48);
            enterButton.ForeColor = Color.FromArgb(24, 20, 8);
            enterButton.Font = new Font("Segoe UI", 10f, FontStyle.Bold);
            enterButton.FlatAppearance.BorderSize = 0;
            enterButton.Click += OnEnterClick;

            stopButton = new Button();
            stopButton.Text = "Detener";
            stopButton.Enabled = false;
            stopButton.Size = new Size(120, 38);
            stopButton.Location = new Point(188, 188);
            stopButton.FlatStyle = FlatStyle.Flat;
            stopButton.BackColor = Color.FromArgb(36, 40, 46);
            stopButton.ForeColor = Color.White;
            stopButton.FlatAppearance.BorderColor = Color.FromArgb(80, 84, 90);
            stopButton.Click += OnStopClick;

            Controls.Add(title);
            Controls.Add(subtitle);
            Controls.Add(statusLabel);
            Controls.Add(llmLabel);
            Controls.Add(enterButton);
            Controls.Add(stopButton);

            Shown += delegate { BeginStart(); };
        }

        private void OnEnterClick(object sender, EventArgs e)
        {
            if (Probe(OfficeUrl))
            {
                OpenOffice();
                return;
            }
            BeginStart();
        }

        private void OnStopClick(object sender, EventArgs e)
        {
            if (busy)
            {
                return;
            }
            busy = true;
            enterButton.Enabled = false;
            stopButton.Enabled = false;
            SetStatus("Deteniendo la oficina...");
            ThreadPool.QueueUserWorkItem(delegate
            {
                string error = RunScript("stop.ps1");
                busy = false;
                if (error != null)
                {
                    SetStatus(error);
                }
                else
                {
                    SetStatus("Oficina detenida. Pulsa Entrar para volver a encenderla.");
                }
                SetButtons(true, true);
            });
        }

        private void BeginStart()
        {
            if (busy)
            {
                return;
            }
            busy = true;
            SetButtons(false, false);
            ThreadPool.QueueUserWorkItem(delegate { StartWorker(); });
        }

        private void StartWorker()
        {
            try
            {
                SetStatus("Comprobando la oficina...");
                RefreshLlmStatus();

                bool officeUp = Probe(OfficeUrl);
                bool bridgeUp = Probe(BridgeUrl);
                if (officeUp && bridgeUp)
                {
                    SetStatus("La oficina ya está encendida. Abriendo el navegador...");
                    OpenOffice();
                    SetStatus("Listo. La oficina está abierta en el navegador.");
                    SetButtons(true, true);
                    return;
                }

                if (!File.Exists(Path.Combine(root, "package.json")))
                {
                    SetStatus("Este programa tiene que estar dentro de la carpeta del proyecto.");
                    SetButtons(true, false);
                    return;
                }

                if (!Directory.Exists(Path.Combine(root, "node_modules")))
                {
                    SetStatus("Instalando dependencias. La primera vez tarda un poco...");
                    string installError = RunCommand("npm.cmd", "install");
                    if (installError != null)
                    {
                        SetStatus(installError);
                        SetButtons(true, false);
                        return;
                    }
                }

                SetStatus("Iniciando el puente y la oficina...");
                string startError = RunScript("start.ps1");
                if (startError != null)
                {
                    SetStatus(startError);
                    SetButtons(true, true);
                    return;
                }

                SetStatus("Esperando a que la oficina responda...");
                DateTime deadline = DateTime.UtcNow.AddSeconds(90);
                while (DateTime.UtcNow < deadline)
                {
                    if (Probe(OfficeUrl) && Probe(BridgeUrl))
                    {
                        RefreshLlmStatus();
                        SetStatus("Listo. Abriendo la oficina...");
                        OpenOffice();
                        SetStatus("Listo. La oficina está abierta en el navegador.");
                        SetButtons(true, true);
                        return;
                    }
                    Thread.Sleep(1000);
                }

                RefreshLlmStatus();
                if (Probe(OfficeUrl))
                {
                    SetStatus("La oficina abrió, pero el puente todavía no responde.");
                    OpenOffice();
                    SetButtons(true, true);
                    return;
                }

                SetStatus("No arrancó a tiempo. Comprueba que Node.js esté instalado y pulsa Entrar para reintentar.");
                SetButtons(true, true);
            }
            catch (Exception ex)
            {
                SetStatus(ex.Message);
                SetButtons(true, true);
            }
            finally
            {
                busy = false;
            }
        }

        private void RefreshLlmStatus()
        {
            string text = Probe(LlmUrl)
                ? "FreeLLMAPI activo en 127.0.0.1:31415"
                : "FreeLLMAPI no responde. Enciende el proxy para que los agentes hablen.";
            if (IsDisposed)
            {
                return;
            }
            BeginInvoke(new Action(delegate { llmLabel.Text = text; }));
        }

        private void SetStatus(string text)
        {
            if (IsDisposed)
            {
                return;
            }
            BeginInvoke(new Action(delegate { statusLabel.Text = text; }));
        }

        private void SetButtons(bool enterEnabled, bool stopEnabled)
        {
            if (IsDisposed)
            {
                return;
            }
            BeginInvoke(new Action(delegate
            {
                enterButton.Enabled = enterEnabled;
                stopButton.Enabled = stopEnabled;
            }));
        }

        private static void OpenOffice()
        {
            Process.Start(OfficeUrl);
        }

        private string RunScript(string scriptName)
        {
            string path = Path.Combine(root, scriptName);
            if (!File.Exists(path))
            {
                return "No se encontró " + scriptName + " junto al programa.";
            }
            return RunCommand(
                "powershell.exe",
                "-NoProfile -ExecutionPolicy Bypass -File \"" + path + "\"");
        }

        private string RunCommand(string fileName, string arguments)
        {
            var psi = new ProcessStartInfo();
            psi.FileName = fileName;
            psi.Arguments = arguments;
            psi.WorkingDirectory = root;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;

            var output = new StringBuilder();
            var error = new StringBuilder();
            using (Process process = Process.Start(psi))
            {
                if (process == null)
                {
                    return "No se pudo ejecutar " + fileName + ".";
                }

                process.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e)
                {
                    if (e.Data != null)
                    {
                        output.AppendLine(e.Data);
                    }
                };
                process.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e)
                {
                    if (e.Data != null)
                    {
                        error.AppendLine(e.Data);
                    }
                };
                process.BeginOutputReadLine();
                process.BeginErrorReadLine();
                if (!process.WaitForExit(120000))
                {
                    try
                    {
                        process.Kill();
                    }
                    catch
                    {
                    }
                    return "El arranque tardó demasiado.";
                }
                process.WaitForExit();
                if (process.ExitCode != 0)
                {
                    string message = error.Length > 0 ? error.ToString() : output.ToString();
                    message = message.Trim();
                    if (message.Length > 280)
                    {
                        message = message.Substring(0, 280);
                    }
                    if (message.Length == 0)
                    {
                        return fileName + " terminó con error.";
                    }
                    return message;
                }
            }
            return null;
        }

        internal static bool Probe(string url)
        {
            try
            {
                var request = (HttpWebRequest)WebRequest.Create(url);
                request.Method = "GET";
                request.Timeout = 2500;
                request.ReadWriteTimeout = 2500;
                request.AllowAutoRedirect = true;
                using (var response = (HttpWebResponse)request.GetResponse())
                {
                    int code = (int)response.StatusCode;
                    return code >= 200 && code < 500;
                }
            }
            catch (WebException ex)
            {
                var response = ex.Response as HttpWebResponse;
                if (response != null)
                {
                    int code = (int)response.StatusCode;
                    return code >= 200 && code < 500;
                }
                return false;
            }
            catch
            {
                return false;
            }
        }
    }
}
