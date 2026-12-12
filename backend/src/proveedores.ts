import Anthropic from "@anthropic-ai/sdk";

/**
 * Dos proveedores de IA intercambiables:
 * - "ollama": modelo local; los documentos no salen del computador.
 * - "claude": API de Anthropic; más rápido y preciso, pero el texto se envía a Anthropic.
 */
export type Proveedor = "ollama" | "claude";

export const OLLAMA_URL = process.env.OLLAMA_URL ?? "http://localhost:11434";
export const OLLAMA_MODEL = process.env.MODEL ?? "qwen2.5:7b-instruct";
export const CLAUDE_MODEL = process.env.CLAUDE_MODEL ?? "claude-opus-5-5";
const NUM_CTX = Number(process.env.NUM_CTX ?? 4096);

export const PROVEEDOR_DEFECTO: Proveedor = process.env.PROVIDER === "claude" ? "claude" : "ollama";
export const esProveedor = (p: unknown): p is Proveedor => p === "ollama" || p === "claude";

/** Claude está disponible si hay credenciales en el entorno (backend/.env). */
export const claudeConfigurado = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

export const modeloDe = (p: Proveedor) => (p === "claude" ? CLAUDE_MODEL : OLLAMA_MODEL);

/** Requisitos por llamada: un modelo local de 7B rinde mejor con pocos; Claude los evalúa todos juntos. */
export const tamGrupo = (p: Proveedor) => (p === "claude" ? 100 : 4);

let cliente: Anthropic | null = null;
const anthropic = () => (cliente ??= new Anthropic());

export class ErrorProveedor extends Error {}

/** Llama al proveedor con salida JSON forzada por esquema y devuelve el objeto parseado (o {} si no se pudo). */
export async function generarJSON(
  proveedor: Proveedor,
  system: string,
  user: string,
  schema: Record<string, unknown>,
  signal: AbortSignal,
): Promise<any> {
  if (proveedor === "claude") return generarClaude(system, user, schema, signal);
  return generarOllama(system, user, schema, signal);
}

async function generarOllama(system: string, user: string, schema: Record<string, unknown>, signal: AbortSignal) {
  let resp: Response;
  try {
    resp = await fetch(`${OLLAMA_URL}/api/chat`, {
      method: "POST",
      signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: OLLAMA_MODEL,
        stream: false,
        format: schema,
        keep_alive: "30m",
        // 4096 de contexto deja el modelo 100% en una GPU de 6 GB; con 8192 una parte cae a CPU y es mucho más lento.
        options: { temperature: 0, num_ctx: NUM_CTX },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
  } catch (e) {
    if (signal.aborted) throw e;
    throw new ErrorProveedor("No se puede conectar con Ollama. ¿Está iniciado?");
  }
  if (!resp.ok) throw new ErrorProveedor(`Ollama respondió ${resp.status}`);
  const j: any = await resp.json();
  try {
    return JSON.parse(j.message?.content ?? "{}");
  } catch {
    return {};
  }
}

async function generarClaude(system: string, user: string, schema: Record<string, unknown>, signal: AbortSignal) {
  if (!claudeConfigurado()) throw new ErrorProveedor("Falta ANTHROPIC_API_KEY en backend/.env");
  try {
    const msg = await anthropic().beta.messages.create(
      {
        model: CLAUDE_MODEL,
        max_tokens: 16000,
        // Si un clasificador de seguridad rechaza la solicitud, la API la reintenta con el modelo recomendado.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "medium", format: { type: "json_schema", schema } },
        system,
        messages: [{ role: "user", content: user }],
      },
      { signal },
    );
    if (msg.stop_reason === "refusal") throw new ErrorProveedor("Claude rechazó analizar este documento.");
    if (msg.stop_reason === "max_tokens") throw new ErrorProveedor("La respuesta de Claude quedó incompleta (límite de tokens).");
    const texto = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    try {
      return JSON.parse(texto);
    } catch {
      return {};
    }
  } catch (e) {
    if (signal.aborted || e instanceof ErrorProveedor) throw e;
    if (e instanceof Anthropic.AuthenticationError) throw new ErrorProveedor("La API key de Claude no es válida.");
    if (e instanceof Anthropic.RateLimitError) throw new ErrorProveedor("Claude: límite de uso alcanzado, intenta en un momento.");
    if (e instanceof Anthropic.APIError) throw new ErrorProveedor(`Error de la API de Claude (${e.status ?? "sin estado"}).`);
    throw new ErrorProveedor("No se puede conectar con la API de Claude.");
  }
}
