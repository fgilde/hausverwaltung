"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Kacheln wählen und sortieren; schreibt die Auswahl als JSON in das versteckte Feld „tiles“. */
export function TilePicker({ all, selected, labels }: { all: string[]; selected: string[]; labels: Record<string, string> }) {
  const [order, setOrder] = useState<string[]>([...selected, ...all.filter((k) => !selected.includes(k))]);
  const [on, setOn] = useState<Set<string>>(new Set(selected));
  const move = (i: number, d: -1 | 1) =>
    setOrder((o) => {
      const j = i + d;
      if (j < 0 || j >= o.length) return o;
      const n = [...o];
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });
  return (
    <div className="max-h-[60vh] space-y-1 overflow-y-auto" data-testid="tile-picker">
      <input type="hidden" name="tiles" value={JSON.stringify(order.filter((k) => on.has(k)))} />
      {order.map((k, i) => (
        <div key={k} className="flex items-center gap-2 rounded-md border px-2 py-1 text-sm">
          <input
            type="checkbox"
            className="size-4"
            checked={on.has(k)}
            data-testid={`tile-${k}`}
            onChange={(e) =>
              setOn((s) => {
                const n = new Set(s);
                if (e.target.checked) n.add(k);
                else n.delete(k);
                return n;
              })
            }
          />
          <span className={on.has(k) ? "flex-1" : "flex-1 text-muted-foreground"}>{labels[k] ?? k}</span>
          <Button type="button" variant="ghost" size="icon" className="size-7" disabled={i === 0} onClick={() => move(i, -1)} aria-label="↑" data-testid={`tile-up-${k}`}>
            <ArrowUp className="size-3.5" />
          </Button>
          <Button type="button" variant="ghost" size="icon" className="size-7" disabled={i === order.length - 1} onClick={() => move(i, 1)} aria-label="↓">
            <ArrowDown className="size-3.5" />
          </Button>
        </div>
      ))}
    </div>
  );
}
