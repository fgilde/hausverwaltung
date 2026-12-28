"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { LinkPending } from "@/components/link-pending";
import { activeNavHref, flatNav, navGroups, type NavItem } from "@/lib/nav";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import { APP_VERSION_LABEL, APP_VERSION_FULL } from "@/lib/version";

type SidebarProps = { logoUrl?: string; superAdmin?: boolean; hasWeg?: boolean };

// useSearchParams braucht eine Suspense-Grenze, sonst fällt die Seite beim Server-Rendern auf Client-Rendering zurück
export function AppSidebar(props: SidebarProps) {
  return (
    <Suspense fallback={<SidebarInner {...props} search="" />}>
      <SidebarWithSearch {...props} />
    </Suspense>
  );
}

function SidebarWithSearch(props: SidebarProps) {
  const search = useSearchParams();
  return <SidebarInner {...props} search={search?.toString() ?? ""} />;
}

function SidebarInner({ logoUrl, superAdmin = false, hasWeg = true, search }: SidebarProps & { search: string }) {
  const t = useTranslations();
  const pathname = usePathname();
  // Handy (#329): nach Klick auf einen Eintrag der untersten Ebene schließt sich das Menü
  const { isMobile, setOpenMobile } = useSidebar();
  const leaf = () => isMobile && setOpenMobile(false);
  const visible = (i: NavItem) => (!i.superAdmin || superAdmin) && (!i.weg || hasWeg);
  const groups = navGroups.map((g) => ({ ...g, items: g.items.filter(visible).map((i) => ({ ...i, children: i.children?.filter(visible) })) }));
  const active = activeNavHref(flatNav(groups), pathname, new URLSearchParams(search));
  // von Hand auf-/zugeklappt; sonst offen, solange der Hauptpunkt oder ein Unterpunkt aktiv ist
  const [toggled, setToggled] = useState<Record<string, boolean>>({});

  return (
    <Sidebar>
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-1.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logoUrl ?? "/icon.png"} alt="HaVeWa" className="size-8 rounded-md object-contain" />
          <div className="grid leading-tight">
            <span className="font-semibold">{t("app.name")}</span>
            <span className="text-xs text-muted-foreground">{t("app.tagline")}</span>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        {groups.map((group) => (
          <SidebarGroup key={group.labelKey}>
            <SidebarGroupLabel>{t(group.labelKey)}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {group.items.map((item) => {
                  const kids = item.children ?? [];
                  const inside = active === item.href || kids.some((k) => k.href === active);
                  const open = toggled[item.href] ?? inside;
                  return (
                    <SidebarMenuItem key={item.href}>
                      <SidebarMenuButton render={<Link href={item.href} onClick={leaf} />} isActive={active === item.href} tooltip={t(item.key)} data-testid={`nav-${item.href.slice(1)}`}>
                        <item.icon />
                        <span>{t(item.key)}</span>
                        <LinkPending />
                      </SidebarMenuButton>
                      {kids.length > 0 && (
                        <>
                          <SidebarMenuAction
                            aria-label={t(item.key)}
                            aria-expanded={open}
                            data-testid={`nav-toggle-${item.href.slice(1)}`}
                            onClick={() => setToggled((s) => ({ ...s, [item.href]: !open }))}
                          >
                            <ChevronRight className={cn("transition-transform", open && "rotate-90")} />
                          </SidebarMenuAction>
                          {open && (
                            <SidebarMenuSub>
                              {kids.map((k) => (
                                <SidebarMenuSubItem key={k.href}>
                                  <SidebarMenuSubButton render={<Link href={k.href} onClick={leaf} />} isActive={active === k.href} data-testid={`nav-${k.href.slice(1).replace(/[/?=]/g, "-")}`}>
                                    <k.icon />
                                    <span>{t(k.key)}</span>
                                  </SidebarMenuSubButton>
                                </SidebarMenuSubItem>
                              ))}
                            </SidebarMenuSub>
                          )}
                        </>
                      )}
                    </SidebarMenuItem>
                  );
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        ))}
      </SidebarContent>
      <SidebarFooter>
        <div className="px-2 py-1 text-xs text-muted-foreground" title={APP_VERSION_FULL}>
          {APP_VERSION_LABEL}
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
