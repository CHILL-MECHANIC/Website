import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { HeaderSearchIcon } from "@/components/HeaderNavIcons";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { serviceDetails } from "@/pages/ServiceDetail";
import { DEFAULT_CITY } from "@/pages/ServiceRoute";
import { SEARCH_TERMS } from "@/data/searchTerms";
import { catalogueFromDetails, rankServiceSuggestions, shouldFilterSuggestions } from "@/utils/serviceSearch";

const CATALOGUE = catalogueFromDetails(serviceDetails);

// Header search over every category and service item. Filtering is local: the
// default list stays until 4 characters, then ranked catalogue matches replace it.
export default function ServiceSearch() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const quick = SEARCH_TERMS.find(t => t.term.toLowerCase() === query.trim().toLowerCase());
  const filtered = shouldFilterSuggestions(query) && !quick;

  const { groups, showQuickTerms } = useMemo(() => {
    const defaults = CATALOGUE.map(category => ({ ...category, showAll: true, services: category.services }));
    if (quick) {
      return {
        showQuickTerms: false,
        groups: CATALOGUE.map(category => ({
          ...category,
          showAll: false,
          services: category.services.filter(item => quick.ids.test(item.id)),
        })).filter(category => category.services.length),
      };
    }
    if (!filtered) return { showQuickTerms: true, groups: defaults };
    const ranked = rankServiceSuggestions(query, CATALOGUE);
    if (!ranked.length) return { showQuickTerms: true, groups: defaults };
    return { showQuickTerms: false, groups: ranked };
  }, [filtered, query, quick]);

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
      <CommandDialog open={open} onOpenChange={setOpen} shouldFilter={false}>
        <CommandInput value={query} onValueChange={setQuery} placeholder="Search services, e.g. AC gas refill, RO install..." />
        {showQuickTerms && <div className="flex flex-wrap gap-2 border-b p-3">
          {SEARCH_TERMS.map(t => <Button key={t.term} type="button" size="sm" variant="outline" className="h-8 rounded-full text-xs" onClick={() => setQuery(t.term)}>
              {t.term}
            </Button>)}
        </div>}
        <CommandList>
          <CommandEmpty>No matching service. Try "AC", "fridge" or "geyser".</CommandEmpty>
          {groups.map(category => {
            if (!category.services.length && !category.showAll) return null;
            return <CommandGroup key={category.type} heading={category.showAll ? category.title : undefined}>
              {category.showAll && <CommandItem value={`${category.type}-all`} onSelect={() => go(`/services/${category.type}/${DEFAULT_CITY}`)}>
                <span className="font-medium">All {category.title}</span>
              </CommandItem>}
              {category.services.map(item => <CommandItem key={item.id} value={item.id} onSelect={() => go(`/services/${category.type}/${item.id}`)}>
                  <span className="flex-1 truncate">{item.name}</span>
                  <span className="ml-3 text-sm text-muted-foreground tabular-nums">₹{item.price}</span>
                </CommandItem>)}
            </CommandGroup>;
          })}
        </CommandList>
      </CommandDialog>
    </>;
}
