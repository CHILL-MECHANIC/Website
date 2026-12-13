// Everyday phrases people type, mapped to the service ids they mean.
export const SEARCH_TERMS: { term: string; ids: RegExp }[] = [
  { term: 'AC cleaning', ids: /^ac-(foam|power-jet)-/ },
  { term: 'AC gas refill', ids: /^ac-gas-refill$/ },
  { term: 'AC not cooling', ids: /^ac-not-cooling$/ },
  { term: 'AC installation', ids: /^ac-.*-(installation|uninstall)$/ },
  { term: 'Fridge repair', ids: /^fridge-/ },
  { term: 'Washing machine service', ids: /^wm-.*-(service|jet)$/ },
  { term: 'RO service', ids: /^ro-.*service$/ },
  { term: 'Geyser service', ids: /^geyser-service$/ },
];
