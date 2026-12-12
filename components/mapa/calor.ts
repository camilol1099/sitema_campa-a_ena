import L from "leaflet";

// Capa de calor propia (sin librerías): manchas que se suman donde hay más personas
// y se pintan de verde (pocas) a amarillo y rojo (muchas).

export type PuntoCalor = { lat: number; lon: number; peso: number };

/** Radio de cada mancha, en metros sobre el terreno (más o menos medio barrio). */
const RADIO_METROS = 380;

// Verde hoja → amarillo → acento de la marca.
const PASOS: [number, string][] = [
  [0.15, "#48a733"],
  [0.5, "#f2b233"],
  [0.85, "#e8431e"],
];

let paleta: Uint8ClampedArray | null = null;
function crearPaleta() {
  if (paleta) return paleta;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 1;
  const ctx = c.getContext("2d")!;
  const g = ctx.createLinearGradient(0, 0, 256, 0);
  for (const [p, color] of PASOS) g.addColorStop(p, color);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 1);
  paleta = ctx.getImageData(0, 0, 256, 1).data;
  return paleta;
}

export class CapaCalor extends L.Layer {
  private puntos: PuntoCalor[] = [];
  private lienzo: HTMLCanvasElement | null = null;

  definir(puntos: PuntoCalor[]) {
    this.puntos = puntos;
    if (this._map) this.redibujar();
    return this;
  }

  onAdd(map: L.Map) {
    this.lienzo = L.DomUtil.create("canvas", "leaflet-zoom-hide capa-calor") as HTMLCanvasElement;
    this.lienzo.style.pointerEvents = "none";
    map.getPanes().overlayPane.appendChild(this.lienzo);
    map.on("moveend zoomend resize", this.redibujar, this);
    this.redibujar();
    return this;
  }

  onRemove(map: L.Map) {
    map.off("moveend zoomend resize", this.redibujar, this);
    this.lienzo?.remove();
    this.lienzo = null;
    return this;
  }

  private redibujar() {
    const map = this._map;
    const c = this.lienzo;
    if (!map || !c) return;
    const tam = map.getSize();
    if (tam.x <= 0 || tam.y <= 0) return;
    c.width = tam.x;
    c.height = tam.y;
    L.DomUtil.setPosition(c, map.containerPointToLayerPoint([0, 0]));
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.clearRect(0, 0, tam.x, tam.y);
    if (!this.puntos.length) return;

    // Metros por píxel en Valledupar a este zoom: la mancha mantiene su tamaño sobre el terreno.
    const lat = map.getCenter().lat;
    const mpp = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / 2 ** (map.getZoom() + 8);
    const r = Math.max(14, Math.min(160, RADIO_METROS / mpp));
    const max = Math.max(...this.puntos.map((p) => p.peso));

    // 1) Intensidad: manchas grises que se suman.
    for (const p of this.puntos) {
      const pt = map.latLngToContainerPoint([p.lat, p.lon]);
      if (pt.x < -r || pt.y < -r || pt.x > tam.x + r || pt.y > tam.y + r) continue;
      const g = ctx.createRadialGradient(pt.x, pt.y, 0, pt.x, pt.y, r);
      g.addColorStop(0, "rgba(0,0,0,1)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.globalAlpha = 0.12 + 0.88 * Math.sqrt(p.peso / max);
      ctx.fillStyle = g;
      ctx.fillRect(pt.x - r, pt.y - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;

    // 2) Color según la intensidad.
    const img = ctx.getImageData(0, 0, tam.x, tam.y);
    const d = img.data;
    const pal = crearPaleta();
    for (let i = 3; i < d.length; i += 4) {
      const a = d[i]!;
      if (!a) continue;
      const j = a * 4;
      d[i - 3] = pal[j]!;
      d[i - 2] = pal[j + 1]!;
      d[i - 1] = pal[j + 2]!;
      d[i] = Math.min(200, a * 1.6);
    }
    ctx.putImageData(img, 0, 0);
  }
}
