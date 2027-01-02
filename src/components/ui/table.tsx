"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/** Spaltenauswahl (components/table-columns): Köpfe und Zellen mit `col` erscheinen nur, wenn die Spalte an ist. */
export interface ColumnsContext {
  visible: (col: string) => boolean
  register: (col: string, label: string) => () => void
}
export const ColumnsCtx = React.createContext<ColumnsContext | null>(null)

function Table({ className, ...props }: React.ComponentProps<"table">) {
  return (
    <div
      data-slot="table-container"
      className="relative w-full overflow-x-auto"
    >
      <table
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

function textOf(node: React.ReactNode): string {
  return React.Children.toArray(node)
    .map((n) => (typeof n === "string" || typeof n === "number" ? String(n) : React.isValidElement<{ children?: React.ReactNode }>(n) ? textOf(n.props.children) : ""))
    .join("")
}

function TableHead({ className, col, ...props }: React.ComponentProps<"th"> & { col?: string }) {
  const columns = React.useContext(ColumnsCtx)
  const register = columns?.register
  const label = col ? textOf(props.children).replace(/\s+/g, " ").trim() : ""
  React.useEffect(() => (col ? register?.(col, label) : undefined), [register, col, label])
  if (col && columns && !columns.visible(col)) return null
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

function TableCell({ className, col, ...props }: React.ComponentProps<"td"> & { col?: string }) {
  const columns = React.useContext(ColumnsCtx)
  if (col && columns && !columns.visible(col)) return null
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
