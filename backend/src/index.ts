import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as store from "./store.js";
import { extraerTexto, formatoDe } from "./extract.js";
import { actualizarPuntaje, aplicarSugerencia, auditar, cargarRequisitos, requisitosPara, resolverAplicado } from "./auditor.js";
import { CLAUDE_MODEL, ErrorProveedor, OLLAMA_MODEL, OLLAMA_URL, PROVEEDOR_DEFECTO, claudeConfigurado, esProveedor } from "./proveedores.js";
import { TIPOS_DOCUMENTO, esTipo } from "./tipos.js";
import { refinar } from "./refinar.js";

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

// Edición manual del texto. La auditoría anterior queda marcada como desactualizada.
app.put("/api/documentos/:id", (req, res) => {
  const d = store.obtener(req.params.id);
  if (!d) return res.status(404).json({ error: "No existe" });
  const texto = req.body?.texto;
  if (typeof texto !== "string" || !texto.trim()) return res.status(400).json({ error: "El texto no puede quedar vacío" });
  d.texto = texto.replace(/\r\n?/g, "\n");
  if (d.auditoria) d.auditoria.desactualizada = true;
  store.guardar(d);
  res.json(d);
});

// Aplica la sugerencia de un requisito, re-evalúa solo ese requisito y actualiza el puntaje.
app.post("/api/documentos/:id/aplicar/:rid", (req, res) => {
  // Determinista: aplicar la corrección propuesta resuelve el requisito al instante (sin IA).
  const d = store.obtener(req.params.id);
  if (!d?.auditoria) return res.status(404).json({ error: "El documento no existe o no está auditado" });
  const r = d.auditoria.resultados.find((x) => x.requisito_id === req.params.rid);
  if (!r?.sugerencia) return res.status(400).json({ error: "Este requisito no tiene una sugerencia para aplicar" });
  const { texto, insertado } = aplicarSugerencia(d.texto, r);
  d.texto = texto;
  const reqDef = requisitosPara(d).find((q) => q.id === r.requisito_id);
  const nuevo = resolverAplicado(texto, reqDef, r.requisito_id, insertado);
  const a = d.auditoria;
  a.resultados = a.resultados.map((x) => (x.requisito_id === r.requisito_id ? nuevo : x));
  actualizarPuntaje(a);
  store.guardar(d);
  console.log(`[aplicar] doc=${d.id.slice(0, 8)} req=${r.requisito_id} -> ${nuevo.estado} puntaje=${a.puntaje}`);
  res.json({ documento: d, insertado, resultado: nuevo });
});

// Aplica las propuestas aceptadas en Refinar: guarda el texto y resuelve sus requisitos al instante.
app.post("/api/documentos/:id/aplicar-refinamiento", (req, res) => {
  const d = store.obtener(req.params.id);
  if (!d?.auditoria) return res.status(404).json({ error: "El documento no existe o no está auditado" });
  const { texto, cambios } = req.body ?? {};
  if (typeof texto !== "string" || !texto.trim() || !Array.isArray(cambios)) return res.status(400).json({ error: "Solicitud inválida" });
  d.texto = texto.replace(/\r\n?/g, "\n");
  const defs = requisitosPara(d);
  const a = d.auditoria;
  let n = 0;
  for (const c of cambios as { requisitos?: unknown; texto?: unknown }[]) {
    const ids = Array.isArray(c?.requisitos) ? c.requisitos.filter((x): x is string => typeof x === "string") : [];
    const insertado = typeof c?.texto === "string" ? c.texto.trim() : "";
    for (const rid of ids) {
      if (!a.resultados.some((x) => x.requisito_id === rid)) continue;
      const nuevo = resolverAplicado(d.texto, defs.find((q) => q.id === rid), rid, insertado);
      a.resultados = a.resultados.map((x) => (x.requisito_id === rid ? nuevo : x));
      n++;
    }
  }
  a.desactualizada = false;
  actualizarPuntaje(a);
  store.guardar(d);
  console.log(`[aplicar-refinamiento] doc=${d.id.slice(0, 8)} requisitos=${n} puntaje=${a.puntaje}`);
  res.json(d);
});

// Fase 2 — Refinar: propuestas de reescritura por párrafo + cláusulas faltantes (NDJSON). No modifica el documento.
app.post("/api/documentos/:id/refinar", async (req, res) => {
  const d = store.obtener(req.params.id);
  if (!d?.auditoria) return res.status(404).json({ error: "Primero audita el documento" });
  const proveedor = req.query.proveedor ?? d.auditoria.proveedor ?? PROVEEDOR_DEFECTO;
  if (!esProveedor(proveedor)) return res.status(400).json({ error: "Proveedor inválido (ollama o claude)" });
  if (proveedor === "claude" && !claudeConfigurado()) return res.status(400).json({ error: "Claude no está configurado: falta ANTHROPIC_API_KEY en backend/.env" });
  const ac = new AbortController();
  res.on("close", () => {
    if (!res.writableFinished) ac.abort();
  });
  res.setHeader("content-type", "application/x-ndjson; charset=utf-8");
  res.setHeader("cache-control", "no-cache");
  const send = (e: unknown) => res.write(JSON.stringify(e) + "\n");
  const t0 = Date.now();
  let n = 0;
  try {
    for await (const ev of refinar(d, proveedor, ac.signal)) {
      if (ev.tipo === "propuesta") n++;
      send(ev);
    }
    console.log(`[refinar] doc=${d.id.slice(0, 8)} proveedor=${proveedor} propuestas=${n} ${Date.now() - t0}ms`);
  } catch (e: any) {
    if (ac.signal.aborted) return;
    send({ tipo: "error", mensaje: e instanceof ErrorProveedor ? e.message : "No se pudo refinar el documento" });
  }
  res.end();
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
      if (ev.tipo !== "fin") send(ev);
      else {
        // Se conserva la evolución del puntaje entre auditorías (por ejemplo, antes y después de refinar).
        const previo = d.auditoria?.historial ?? [];
        if (ev.auditoria.puntaje !== null && previo.length) ev.auditoria.historial = [...previo, ev.auditoria.puntaje].slice(-12);
        d.auditoria = ev.auditoria;
        store.guardar(d);
        send(ev); // se envía después de completar el historial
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
