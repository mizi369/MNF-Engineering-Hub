import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import { Server } from "socket.io";
import http from "http";
import pkg from "whatsapp-web.js";
const { Client, LocalAuth } = pkg;
import QRCode from "qrcode";

async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: "*", methods: ["GET", "POST"] }
  });
  const PORT = 3000;

  let qrCodeDataUrl: string | null = null;
  let isReady = false;
  let profilePicUrl: string | null = null;

  console.log("[SERVER] Configuring WhatsApp client...");
  const client = new Client({
    authStrategy: new LocalAuth({
        dataPath: path.join(process.cwd(), '.wwebjs_auth')
    }),
    puppeteer: {
      headless: true,
      args: [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--disable-accelerated-2d-canvas',
        '--no-first-run',
        '--no-zygote',
        '--single-process',
        '--disable-gpu'
      ]
    }
  });

  io.on("connection", (socket) => {
    console.log("[SOCKET] Client connected:", socket.id);
    socket.emit("whatsapp-status", { isReady, qrCode: qrCodeDataUrl, profilePicUrl });
    
    socket.on("disconnect", () => {
      console.log("[SOCKET] Client disconnected");
    });
  });

  client.on('qr', async (qr: string) => {
    console.log('[WHATSAPP] QR Received');
    try {
      qrCodeDataUrl = await QRCode.toDataURL(qr);
      io.emit("whatsapp-status", { isReady: false, qrCode: qrCodeDataUrl, profilePicUrl: null });
    } catch (err) {
      console.error('[WHATSAPP] QR Error:', err);
    }
  });

  client.on('ready', async () => {
    console.log('[WHATSAPP] Client Ready!');
    isReady = true;
    qrCodeDataUrl = null;
    
    try {
      const contact = await client.getContactById(client.info.wid._serialized);
      profilePicUrl = await contact.getProfilePicUrl();
      console.log('[WHATSAPP] Profile Pic URL:', profilePicUrl);
    } catch (err) {
      console.error('[WHATSAPP] Profile Pic Error:', err);
    }

    io.emit("whatsapp-status", { isReady: true, qrCode: null, profilePicUrl });
  });

  client.on('disconnected', (reason: string) => {
    console.log('[WHATSAPP] Disconnected:', reason);
    isReady = false;
    profilePicUrl = null;
    io.emit("whatsapp-status", { isReady: false, qrCode: null, profilePicUrl: null });
    
    // Attempt auto-reinit
    setTimeout(() => {
        console.log('[WHATSAPP] Attempting re-initialization...');
        client.initialize().catch(e => console.error('[WHATSAPP] Re-init fail:', e));
    }, 5000);
  });

  app.use(express.json());

  // API Routes
  app.get("/api/admin", (req, res) => {
    res.json({
      name: "Admin MNF Engineering",
      phone: "601123456789",
      image: profilePicUrl || "https://placehold.co/400x400/D32F2F/ffffff?text=MNF",
      status: isReady ? "ONLINE" : "OFFLINE"
    });
  });

  app.get("/api/whatsapp/status", (req, res) => {
    res.json({
      isReady,
      qrCode: qrCodeDataUrl,
      profilePicUrl
    });
  });

  app.post("/api/whatsapp/logout", async (req, res) => {
    try {
      await client.logout();
      isReady = false;
      profilePicUrl = null;
      qrCodeDataUrl = null;
      io.emit("whatsapp-status", { isReady: false, qrCode: null, profilePicUrl: null });
      res.json({ success: true });
    } catch (err) {
      res.status(500).json({ error: 'Failed to logout' });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, "0.0.0.0", () => {
    console.log(`[SERVER] MNF Engine running on port ${PORT}`);
    
    console.log('[WHATSAPP] Initializing client...');
    client.initialize().catch((err: Error) => {
      console.error('[WHATSAPP] Initializing client fail:', err);
    });
  });
}

startServer().catch(err => {
    console.error("[SERVER] CRITICAL CRASH:", err);
});
