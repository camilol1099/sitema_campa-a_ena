import type { Evento } from "./tipos";

/** El límite de un paquete de red puede caer en medio de una línea o de un acento. */
export async function* leerEventos(flujo: ReadableStream<Uint8Array>): AsyncGenerator<Evento> {
  const lector = flujo.getReader();
  const deco = new TextDecoder();
  let resto = "";
  try {
    for (;;) {
      const { value, done } = await lector.read();
      const lineas = (resto + deco.decode(value, { stream: !done })).split("\n");
      resto = done ? "" : lineas.pop() ?? "";
      for (const linea of lineas) {
        if (!linea.trim()) continue;
        const evento = JSON.parse(linea) as Evento;
        if (evento.tipo === "fin") return;
        yield evento;
      }
      // Una desconexión puede cerrar el flujo sin lanzar un error.
      if (done) throw new Error("Respuesta incompleta");
    }
  } finally {
    await lector.cancel().catch(() => {});
    lector.releaseLock();
  }
}
