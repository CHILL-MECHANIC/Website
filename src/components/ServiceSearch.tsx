import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { serviceDetails } from "@/pages/ServiceDetail";
import { DEFAULT_CITY } from "@/pages/ServiceRoute";

// Header search over every category and service item. cmdk does the fuzzy filtering.
export default function ServiceSearch() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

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
    navigate(path);
  };

  return <>
      <Button variant="ghost" size="sm" aria-label="Search services" onClick={() => setOpen(true)}>
        <Search className="h-5 w-5" />
      </Button>
      <CommandDialog open={open} onOpenChange={setOpen}>
        <CommandInput placeholder="Search services, e.g. AC gas refill, RO install..." />
        <CommandList>
          <CommandEmpty>No matching service. Try "AC", "fridge" or "geyser".</CommandEmpty>
          {Object.entries(serviceDetails).map(([type, category]) => <CommandGroup key={type} heading={category.title}>
              <CommandItem value={`${type}-all`} keywords={[category.title, category.description]} onSelect={() => go(`/services/${type}/${DEFAULT_CITY}`)}>
                <span className="font-medium">All {category.title}</span>
              </CommandItem>
              {category.services.map(item => <CommandItem key={item.id} value={item.id} keywords={[item.name, category.title, item.description]} onSelect={() => go(`/services/${type}/${item.id}`)}>
                  <span className="flex-1 truncate">{item.name}</span>
                  <span className="ml-3 text-sm text-muted-foreground tabular-nums">₹{item.price}</span>
                </CommandItem>)}
            </CommandGroup>)}
        </CommandList>
      </CommandDialog>
    </>;
}
