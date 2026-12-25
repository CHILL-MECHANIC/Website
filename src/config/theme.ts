/** Christmas theme switch. Turns itself off after this moment; set it in the past to disable now. */
export const CHRISTMAS_ENDS = '2027-01-07T00:00:00+05:30';
export const isChristmas = () => Date.now() < Date.parse(CHRISTMAS_ENDS);

export const PROMO_BANNER_TEXT = 'Avail free gift on your first booking with us';
