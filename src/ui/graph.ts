import type { Commit } from "../shared";

const colors = ["#1f5f63", "#366948", "#824f1d", "#a85438", "#4c6b94"];
const rowHeight = 44;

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
    canvas.height = rowHeight * scale;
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
      if (id) line(lane, 0, lane, id === commit.id ? rowHeight / 2 : rowHeight, lane);
    });
    outgoing.forEach(lane => line(column, rowHeight / 2, lane, rowHeight, lane));
    pen.fillStyle = colors[column % colors.length];
    pen.beginPath();
    pen.arc(x(column), rowHeight / 2, 4, 0, Math.PI * 2);
    pen.fill();
    return canvas;
  });
}
