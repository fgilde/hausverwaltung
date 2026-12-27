"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * Tabellen ab vier Spalten werden zu Karten (globals.css, `data-cards="on"`): am Handy immer, auf dem Tablet, wenn sie
 * nicht in die Breite passen. Die Beschriftung je Wert kommt aus dem Spaltenkopf, leere Werte entfallen.
 */
function labelCells(table: HTMLTableElement) {
  const heads = [...(table.tHead?.rows[0]?.cells ?? [])].flatMap((th) => Array<string>(th.colSpan).fill(th.textContent?.trim() ?? ""))
  for (const row of table.querySelectorAll<HTMLTableRowElement>("tbody tr, tfoot tr")) {
    let col = 0
    for (const td of row.cells) {
      const text = td.textContent?.trim() ?? ""
      const control = !!td.querySelector("button, a, input, select, textarea, img, svg")
      // letzte Spalte nur mit Knöpfen
      const inControls = [...td.querySelectorAll("button, a")].reduce((n, x) => n + (x.textContent?.trim().length ?? 0), 0)
      const isAction = col > 0 && col === heads.length - 1 && control && inControls >= text.replace(/\s+/g, "").length
      td.dataset.label = td.colSpan > 1 || isAction ? "" : (heads[col] ?? "")
      td.toggleAttribute("data-wide", td.colSpan > 1 || (isAction && text !== ""))
      td.toggleAttribute("data-action", isAction)
      td.toggleAttribute("data-empty", !control && (text === "" || text === "–" || text === "—"))
      col += td.colSpan
    }
  }
}

function useCards(ref: React.RefObject<HTMLTableElement | null>) {
  React.useLayoutEffect(() => {
    const table = ref.current
    const box = table?.parentElement
    if (!table || !box) return
    let need = 0 // Breite, die die Tabelle zuletzt als Tabelle brauchte
    let frame = 0
    const run = () => {
      if (!box.clientWidth) return
      const on = table.dataset.cards === "on"
      if (!on) need = table.scrollWidth
      const wanted =
        (table.tHead?.rows[0]?.cells.length ?? 0) > 3 &&
        (window.innerWidth < 640 || (window.innerWidth < 1280 && need > box.clientWidth + 4))
      if (wanted) {
        labelCells(table)
        table.dataset.cards = "on"
      } else if (on) delete table.dataset.cards
    }
    const later = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(run)
    }
    const rows = new MutationObserver(later)
    rows.observe(table, { childList: true, subtree: true, characterData: true })
    const size = new ResizeObserver(later)
    size.observe(box)
    run()
    return () => {
      cancelAnimationFrame(frame)
      rows.disconnect()
      size.disconnect()
    }
  }, [ref])
}

function Table({ className, ...props }: React.ComponentProps<"table">) {
  const ref = React.useRef<HTMLTableElement>(null)
  useCards(ref)
  return (
    <div
      data-slot="table-container"
      className="relative w-full overflow-x-auto"
    >
      <table
        ref={ref}
        data-slot="table"
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:border-b", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b transition-colors hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
