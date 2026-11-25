import { fetchWatchlist } from "@/lib/api";
import { useTerminalStore } from "@/lib/store";

/** Refetch the watchlist into the store. Never rejects; failure sets watchlistError. */
export async function loadWatchlist(): Promise<void> {
  const { setWatchlist, setWatchlistError } = useTerminalStore.getState();
  try {
    setWatchlist(await fetchWatchlist());
  } catch {
    setWatchlistError(true);
  }
}
