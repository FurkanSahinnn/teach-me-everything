/** Warning for a generation whose answer hit the output limit: the run kept
 *  what was complete, so the shortfall has to be said out loud. */
export function truncatedNotice(
  pick: (tr: string, en: string) => string,
  produced: number,
  requested: number,
): { variant: "warn"; title: string; description: string } {
  return {
    variant: "warn",
    title: pick("Yanıt yarıda kesildi", "The answer was cut off"),
    description: pick(
      `İstenen ${requested} öğeden ${produced} tanesi üretildi.`,
      `${produced} of ${requested} requested items were produced.`,
    ),
  };
}
