import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { HeaderSearchIcon } from "@/components/HeaderNavIcons";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { serviceDetails } from "@/pages/ServiceDetail";
import { DEFAULT_CITY } from "@/pages/ServiceRoute";
import { SEARCH_TERMS } from "@/data/searchTerms";

// Header search over every category and service item. cmdk does the fuzzy filtering, except for the
// quick terms, which list exactly their own services.
export default function ServiceSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const quick = SEARCH_TERMS.find(t => t.term.toLowerCase() === query.trim().toLowerCase());

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen(o => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const go = (path: string) => {
    setOpen(false);
    setQuery("");
    navigate(path);
  };

  return <>
      <Button variant="ghost" size="sm" className="nav-elastic nav-elastic-strong px-0 [&_svg]:size-6" aria-label="Search services" onClick={() => setOpen(true)}>
        <HeaderSearchIcon className="h-6 w-6" />
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput value={query} onValueChange={setQuery} placeholder="Search services, e.g. AC gas refill, RO install..." />
        <div className="flex flex-wrap gap-2 border-b p-3">
          {SEARCH_TERMS.map(t => <Button key={t.term} type="button" size="sm" variant={quick === t ? "default" : "outline"} className="h-8 rounded-full text-xs" onClick={() => setQuery(t.term)}>
              {t.term}
            </Button>)}
        </div>
        <CommandList>
          <CommandEmpty>No matching service. Try "AC", "fridge" or "geyser".</CommandEmpty>
          {Object.entries(serviceDetails).map(([type, category]) => {
            const items = quick ? category.services.filter(item => quick.ids.test(item.id)) : category.services;
            if (!items.length) return null;
            return <CommandGroup key={type} heading={category.title}>
              {!quick && <CommandItem value={`${type}-all`} keywords={[category.title, category.description]} onSelect={() => go(`/services/${type}/${DEFAULT_CITY}`)}>
                <span className="font-medium">All {category.title}</span>
              </CommandItem>}
              {items.map(item => <CommandItem key={item.id} value={item.id} keywords={[item.name, category.title, item.description, ...(quick ? [quick.term] : [])]} onSelect={() => go(`/services/${type}/${item.id}`)}>
                  <span className="flex-1 truncate">{item.name}</span>
                  <span className="ml-3 text-sm text-muted-foreground tabular-nums">₹{item.price}</span>
                </CommandItem>)}
            </CommandGroup>;
          })}
        </CommandList>
      </CommandDialog>
    </>;
}
