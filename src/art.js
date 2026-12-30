// Posters, wide backdrops and title logos, all addressable by IMDb id.
// The browser falls back to `fallback` (or initials) when one doesn't exist.

const HOST = 'https://images.metahub.space';

export const IMDB_ID = /^tt\d{5,12}$/;

export function art(imdb, fallback = null) {
  if (!IMDB_ID.test(imdb || '')) {
    return { poster: fallback, posterLarge: fallback, fallback: null, backdrop: null, still: null, logo: null };
  }
  return {
    poster: `${HOST}/poster/small/${imdb}/img`,
    posterLarge: `${HOST}/poster/medium/${imdb}/img`,
    fallback,
    backdrop: `${HOST}/background/medium/${imdb}/img`,
    still: `${HOST}/background/small/${imdb}/img`,
    logo: `${HOST}/logo/medium/${imdb}/img`,
  };
}
