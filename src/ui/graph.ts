import type { Commit } from "../shared";

const colors = ["#4bd8aa", "#829cfc", "#e6b877", "#dc92cd", "#7fcce3"];

export function drawGraph(commits: Commit[]): HTMLCanvasElement[] {
  const lanes: (string | null)[] = [];
  const scale = Math.ceil(window.devicePixelRatio);
  return commits.map(commit => {
    const incoming = lanes.slice();
    let column = lanes.indexOf(commit.id);
    if (column === -1) {
      column = lanes.indexOf(null);
      if (column === -1) column = lanes.length;
    }
    lanes[column] = null;
    const outgoing = commit.parents.map((parent, index) => {
      let lane = lanes.indexOf(parent);
      if (lane === -1) {
        lane = index === 0 ? column : lanes.indexOf(null);
        if (lane === -1) lane = lanes.length;
        lanes[lane] = parent;
      }
      return lane;
    });

    const width = 18 + 12 * Math.max(incoming.length, lanes.length, column + 1);
    const canvas = document.createElement("canvas");
    canvas.width = width * scale;
    canvas.height = 48 * scale;
    canvas.style.width = width + "px";
    canvas.setAttribute("aria-hidden", "true");
    const pen = canvas.getContext("2d");
    if (!pen) return canvas;
    pen.scale(scale, scale);
    const x = (lane: number) => 12 + 12 * lane;
    pen.lineWidth = 1.6;
    function line(from: number, y: number, to: number, end: number, color: number) {
      if (!pen) return;
      pen.strokeStyle = colors[color % colors.length];
      pen.beginPath();
      pen.moveTo(x(from), y);
      pen.lineTo(x(to), end);
      pen.stroke();
    }
    incoming.forEach((id, lane) => {
      if (id) line(lane, 0, lane, id === commit.id ? 24 : 48, lane);
    });
    outgoing.forEach(lane => line(column, 24, lane, 48, lane));
    pen.fillStyle = colors[column % colors.length];
    pen.beginPath();
    pen.arc(x(column), 24, 4, 0, Math.PI * 2);
    pen.fill();
    return canvas;
  });
}
