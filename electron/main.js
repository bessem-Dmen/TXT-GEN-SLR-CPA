// Application de bureau (Windows .exe) : enveloppe Electron autour de index.html.
// Aucune intégration Node côté page : la page reste un site statique ordinaire.
const { app, BrowserWindow, Menu, shell } = require("electron");
const path = require("path");

function createWindow() {
    const win = new BrowserWindow({
        width: 1280,
        height: 860,
        minWidth: 900,
        minHeight: 600,
        icon: path.join(__dirname, "..", "logo-512.png"),
        webPreferences: {
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true
        }
    });

    Menu.setApplicationMenu(null);
    win.loadFile(path.join(__dirname, "..", "index.html"));

    // Les téléchargements (TXT, PDF, modèle Excel) ouvrent une boîte "Enregistrer sous".
    win.webContents.session.on("will-download", (event, item) => {
        item.setSaveDialogOptions({
            title: "Enregistrer le fichier",
            defaultPath: path.join(app.getPath("documents"), item.getFilename())
        });
    });

    // Tout lien externe s'ouvre dans le navigateur, jamais dans l'application.
    win.webContents.setWindowOpenHandler(({ url }) => {
        if (/^https?:/.test(url)) shell.openExternal(url);
        return { action: "deny" };
    });
}

app.whenReady().then(() => {
    createWindow();
    app.on("activate", () => {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
});
