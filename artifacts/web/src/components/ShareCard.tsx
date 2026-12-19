import * as React from "react";
import { Share2 } from "lucide-react";

/**
 * "Share as a picture": draws the key facts onto an image (1200 x 630, the size social sites
 * use for previews) with the source line and the not-a-judgement line, then opens the phone's
 * share menu, or downloads the picture where sharing files is not supported.
 */

function wrap(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = w;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

export async function drawCard(title: string, facts: string[], url: string): Promise<Blob | null> {
  const c = document.createElement("canvas");
  c.width = 1200;
  c.height = 630;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const font = 'Arial, "Helvetica Neue", Helvetica, sans-serif';
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, 1200, 630);
  ctx.fillStyle = "#1d70b8";
  ctx.fillRect(0, 0, 1200, 18);
  ctx.fillStyle = "#0b0c0c";
  ctx.font = `bold 54px ${font}`;
  let y = 96;
  for (const l of wrap(ctx, title, 1100).slice(0, 2)) {
    ctx.fillText(l, 50, y);
    y += 62;
  }
  y += 8;
  ctx.font = `30px ${font}`;
  for (const f of facts) {
    const lines = wrap(ctx, f, 1060);
    if (y + lines.length * 40 > 520) break;
    ctx.fillStyle = "#1d70b8";
    ctx.fillRect(50, y - 20, 10, 10);
    ctx.fillStyle = "#0b0c0c";
    for (const l of lines) {
      ctx.fillText(l, 78, y);
      y += 40;
    }
    y += 8;
  }
  ctx.fillStyle = "#f3f2f1";
  ctx.fillRect(0, 540, 1200, 90);
  ctx.fillStyle = "#3f474b";
  ctx.font = `22px ${font}`;
  ctx.fillText("Facts from public registers. Not a judgement or a suggestion of wrongdoing.", 50, 575);
  ctx.fillText(`Not a government website.  ${url.replace(/^https?:\/\//, "")}`.slice(0, 95), 50, 607);
  return new Promise((res) => c.toBlob((b) => res(b), "image/png"));
}

export function ShareCardButton({ title, facts, fileName }: { title: string; facts: string[]; fileName: string }) {
  const [msg, setMsg] = React.useState("");
  const go = async () => {
    const url = window.location.href;
    const blob = await drawCard(title, facts, url);
    if (!blob) {
      setMsg("Could not make the picture on this device.");
      return;
    }
    const file = new File([blob], `${fileName}.png`, { type: "image/png" });
    const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title, text: `${title} – ${url}` });
        setMsg("");
        return;
      } catch {
        // cancelled: fall through to nothing
        return;
      }
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = file.name;
    a.click();
    URL.revokeObjectURL(a.href);
    setMsg("The picture has been downloaded.");
  };
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" onClick={go} className="inline-flex items-center gap-2 border border-[#0b0c0c] bg-white px-3 py-2 text-sm font-bold hover:bg-[#f3f2f1]">
        <Share2 className="h-4 w-4" aria-hidden="true" /> Share as a picture
      </button>
      <span role="status" className="text-sm">
        {msg}
      </span>
    </span>
  );
}
