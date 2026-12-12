# HackaConce_CtrlV
Desafío HackaConce UDD, propuesta por el equipo Ctrl V

## Auditor de datos personales para pymes

Gestor de documentos que revisa políticas de privacidad, contratos con proveedores, formularios de consentimiento y reglamentos internos contra la **Ley 19.628 modificada por la Ley 21.719** (exigible desde el 15-10-2027, según la Ley 21.855). Marca en el texto dónde están las falencias, explica por qué y sugiere una redacción.

- **IA local con [Ollama](https://ollama.com):** los documentos nunca salen del computador.
- **Base de conocimiento:** `data/requisitos.json` es una checklist de requisitos con su artículo. Se recuperan los que aplican al tipo de documento y se evalúan de a 4 por llamada al modelo.
- **Las marcas son citas literales:** el backend descarta cualquier evidencia que no exista en el documento.
- **Controles deterministas:** un "cumple" sin evidencia, o sin la palabra clave exigida (campo `requiere`), se baja a "no cumple".

> Herramienta de apoyo: no reemplaza la revisión de un abogado.

## Requisitos

- Node.js 20 o superior
- Ollama instalado y corriendo
- Modelo: `qwen2.5:7b-instruct` (unos 4,7 GB)

## Cómo levantarlo

```bash
npm run setup     # instala dependencias de la raíz, backend y client
npm run modelo    # descarga el modelo en Ollama (una sola vez)
npm run dev       # backend en :3002 y client en http://localhost:5174
```

En la app, usa **"Cargar documentos de ejemplo"** y luego **"Auditar documento"**.

## Proveedor de IA: local u online

Arriba a la derecha hay un selector entre dos proveedores:

| | 🔒 Local (Ollama) | ☁️ Claude (API de Anthropic) |
|---|---|---|
| Privacidad | El documento no sale del computador | El texto se envía a Anthropic |
| Velocidad | ~1 min por documento (GPU de 6 GB) | Una sola llamada por documento |
| Documentos largos | Solo audita los primeros ~9.000 caracteres (avisa si recorta) | Completos |
| Requiere | Ollama + `npm run modelo` | `ANTHROPIC_API_KEY` |

Para activar Claude:

1. Copia `backend/.env.example` como `backend/.env`.
2. Completa `ANTHROPIC_API_KEY=...`.
3. Reinicia `npm run dev`.

El archivo `.env` está en `.gitignore`: **nunca subas la key a GitHub**. Sin key, el botón de Claude aparece deshabilitado.

Otras variables de `backend/.env`: `PROVIDER` (proveedor por defecto), `CLAUDE_MODEL` (por defecto `claude-opus-5-5`), `OLLAMA_URL`, `MODEL`, `NUM_CTX` y `PORT`.

## Estructura

```
backend/   Express + TypeScript: documentos, extracción de texto (TXT/MD/DOCX) y auditoría con Ollama
  src/auditor.ts   recuperación de requisitos, llamadas al modelo y controles
  src/prompt.ts    prompt del sistema y esquema JSON de salida
client/    Vite + React: gestor de documentos, visor con marcas y panel de falencias
data/
  requisitos.json        checklist de la ley (la "base de conocimiento")
  ley21719_extracto.md   extracto del texto oficial (BCN/LeyChile) con artículos y citas
samples/   documentos ficticios de ejemplo, con falencias conocidas
storage/   documentos subidos (local, no se versiona)
```

## Estado y pendientes

- **Funciona de punta a punta:** subir documentos, auditar, ver marcas y falencias, y cargar ejemplos.
- **Tiempo:** con una GPU de 6 GB, cada documento tarda cerca de 1 minuto. Se bajó `NUM_CTX` a 4096 para que el modelo quepa entero en la GPU, pero esa mejora aún no está medida.
- **Revisión legal:** un abogado debe revisar `data/requisitos.json` antes de cualquier uso real.
- **Ideas:**
  - Exportar un informe en PDF.
  - Detectar el tipo de documento automáticamente.
  - Probar modelos más pequeños o más grandes.
