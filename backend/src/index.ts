import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as store from "./store.js";
import { extraerTexto, formatoDe } from "./extract.js";
import { auditar, cargarRequisitos } from "./auditor.js";
import { CLAUDE_MODEL, ErrorProveedor, OLLAMA_MODEL, OLLAMA_URL, PROVEEDOR_DEFECTO, claudeConfigurado, esProveedor } from "./proveedores.js";
import { TIPOS_DOCUMENTO, esTipo } from "./tipos.js";

const PORT = Number(process.env.PORT ?? 3002);
const SAMPLES = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "samples");

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

app.get("/api/health", async (_req, res) => {
  const claude = { disponible: claudeConfigurado(), modelo: CLAUDE_MODEL };
  try {
    const j: any = await (await fetch(`${OLLAMA_URL}/api/tags`)).json();
    const names: string[] = (j.models ?? []).map((m: any) => m.name);
    res.json({ defecto: PROVEEDOR_DEFECTO, ollama: { activo: true, modelo: OLLAMA_MODEL, modeloListo: names.includes(OLLAMA_MODEL) }, claude });
  } catch {
    res.json({ defecto: PROVEEDOR_DEFECTO, ollama: { activo: false, modelo: OLLAMA_MODEL, modeloListo: false }, claude });
  }
});

app.get("/api/tipos", (_req, res) => res.json(TIPOS_DOCUMENTO));
app.get("/api/requisitos", (_req, res) => res.json(cargarRequisitos()));

app.get("/api/documentos", (_req, res) => res.json(store.listar()));

app.get("/api/documentos/:id", (req, res) => {
  const d = store.obtener(req.params.id);
  d ? res.json(d) : res.status(404).json({ error: "No existe" });
});

app.delete("/api/documentos/:id", (req, res) => {
  store.eliminar(req.params.id) ? res.json({ ok: true }) : res.status(404).json({ error: "No existe" });
});

// Subida de archivo (TXT, MD, DOCX).
app.post("/api/documentos", upload.single("archivo"), async (req, res) => {
  const f = req.file;
  const tipo = req.body?.tipo;
  if (!f) return res.status(400).json({ error: "Falta el archivo" });
  if (!esTipo(tipo)) return res.status(400).json({ error: "Tipo de documento inválido" });
  // multer entrega el nombre en latin1
  const nombre = Buffer.from(f.originalname, "latin1").toString("utf8");
  const formato = formatoDe(nombre);
  if (!formato) return res.status(400).json({ error: "Formato no soportado. Usa TXT, MD o DOCX." });
  try {
    const texto = await extraerTexto(f.buffer, formato);
    if (!texto) return res.status(400).json({ error: "El documento no tiene texto" });
    res.json(store.crear(nombre, tipo, formato, texto));
  } catch {
    res.status(400).json({ error: "No se pudo leer el archivo" });
  }
});

// Cargar los documentos de ejemplo ficticios.
app.post("/api/ejemplos", (_req, res) => {
  const idx = JSON.parse(readFileSync(join(SAMPLES, "index.json"), "utf8")) as { archivo: string; nombre: string; tipo: string }[];
  const existentes = new Set(store.listar().map((d) => d.nombre));
  let n = 0;
  for (const s of idx) {
    if (existentes.has(s.nombre) || !esTipo(s.tipo)) continue;
    store.crear(s.nombre, s.tipo, "md", readFileSync(join(SAMPLES, s.archivo), "utf8").replace(/\r\n?/g, "\n").trim());
    n++;
  }
  res.json({ cargados: n });
});

// Auditoría: respuesta en streaming NDJSON (una línea por evento) para mostrar el avance.
app.post("/api/documentos/:id/auditar", async (req, res) => {
  const d = store.obtener(req.params.id);
  if (!d) return res.status(404).json({ error: "No existe" });
  const proveedor = req.query.proveedor ?? PROVEEDOR_DEFECTO;
  if (!esProveedor(proveedor)) return res.status(400).json({ error: "Proveedor inválido (ollama o claude)" });
  if (proveedor === "claude" && !claudeConfigurado()) return res.status(400).json({ error: "Claude no está configurado: falta ANTHROPIC_API_KEY en backend/.env" });
  const ac = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) ac.abort();
  });
  res.setHeader("content-type", "application/x-ndjson; charset=utf-8");
  res.setHeader("cache-control", "no-cache");
  const send = (e: unknown) => res.write(JSON.stringify(e) + "\n");
  try {
    for await (const ev of auditar(d, proveedor, ac.signal)) {
      send(ev);
      if (ev.tipo === "fin") {
        d.auditoria = ev.auditoria;
        store.guardar(d);
        // Solo metadatos en el log: nunca el contenido del documento.
        console.log(`[auditar] doc=${d.id.slice(0, 8)} proveedor=${proveedor} tipo=${d.tipo} reqs=${ev.auditoria.resultados.length} puntaje=${ev.auditoria.puntaje} ${ev.auditoria.duracion_ms}ms`);
      }
    }
  } catch (e: any) {
    if (ac.signal.aborted) return;
    const mensaje = e instanceof ErrorProveedor ? e.message : "Error al auditar el documento";
    console.error(`[auditar] error proveedor=${proveedor}: ${mensaje}`);
    send({ tipo: "error", mensaje });
  }
  res.end();
});

app.listen(PORT, () => console.log(`Auditor en http://localhost:${PORT}  (por defecto: ${PROVEEDOR_DEFECTO} · Ollama: ${OLLAMA_MODEL} · Claude: ${claudeConfigurado() ? CLAUDE_MODEL : "sin API key"})`));
