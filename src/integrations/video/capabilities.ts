import type { VideoDeps } from "./service.js";

/**
 * Single source of truth for which Auto Video engines, channels and tools are
 * actually ready at runtime — shared by VideoService, `/video` settings and
 * the model-map table so UI badges never drift from execution guards.
 */
export interface VideoCapabilities {
  collab: boolean;
  styled: boolean;
  styledReview: boolean;
  lumreels: boolean;
  hyperframes: boolean;
  aiFix: boolean;
  english: boolean;
  youtube: boolean;
  facebook: boolean;
  youtubeEn: boolean;
  facebookEn: boolean;
  publishAnyVi: boolean;
  publishAnyEn: boolean;
}

export function videoCapabilities(deps: VideoDeps): VideoCapabilities {
  const collab = Boolean(deps.claude && deps.gemini && deps.muse?.media && deps.collab);
  const styled = Boolean(collab && deps.styledFilm);
  const styledReview = Boolean(styled && (deps.strong || deps.filmWatch) && (deps.collab?.reviewRounds ?? 0) > 0);
  const lumreels = Boolean(deps.lumreels);
  const hyperframes = Boolean(collab && deps.hyperframes);
  const aiFix = Boolean(collab && deps.strong && deps.aiFixModels);
  const english = Boolean(deps.tts.langs?.().includes("en"));
  const youtube = Boolean(deps.publisher?.youtubeReady);
  const facebook = Boolean(deps.publisher?.facebookReady);
  const youtubeEn = Boolean(deps.publisherEn?.youtubeReady);
  const facebookEn = Boolean(deps.publisherEn?.facebookReady);
  return {
    collab,
    styled,
    styledReview,
    lumreels,
    hyperframes,
    aiFix,
    english,
    youtube,
    facebook,
    youtubeEn,
    facebookEn,
    publishAnyVi: youtube || facebook,
    publishAnyEn: youtubeEn || facebookEn,
  };
}
