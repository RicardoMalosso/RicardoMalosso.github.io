# Publishing a blog post

Start with [AGENTS.md](AGENTS.md) and [the publishing API](docs/admin-api.md#publish-or-update-a-post). The source of truth is the Supabase working document. The Markdown in `content/` is a fixture. Do not commit a new article there or edit an immutable release.

## Prepare the document

1. Confirm the requested section, languages, publication date and whether you have permission to publish. Check the current list for an existing slug and for the same video under another name.
2. For edits, get the full working document and revision. Preserve unrelated fields, languages and assets. For new posts, start with the following create payload. Use a single stable, lowercase, hyphenated slug across locales.
3. Use ordinary Markdown in each body. Translate meaning, tone, titles and descriptions. The listing and social cards need a nonempty description. A plain article also shows it in the heading. A video post keeps it out of the article. Leave unrequested prose out.

```json
{
  "document": {
    "section": "blog",
    "slug": "example-post",
    "entries": [
      {"locale":"en","section":"blog","slug":"example-post","date":"2026-12-22","title":"Example","description":"A short summary.","body":"English text."},
      {"locale":"pt-br","section":"blog","slug":"example-post","date":"2026-12-22","title":"Exemplo","description":"Um resumo curto.","body":"Texto em português."}
    ],
    "assets": {}
  }
}
```

## Add a subtitled video

Keep `section` set to `blog`. Add these fields to **each entry**, replacing the example values. Place the marker once on its own line. Put any requested introduction above it and the closing text below, separated by blank lines. For a video alone use just the marker.

```json
{
  "originalLanguage": "pt-BR",
  "player": {
    "youtubeUrl": "https://youtu.be/DVFFMl_eTRY",
    "offsetMs": 0,
    "subtitles": {"en":"lyrics/example-post/en.lrc","pt-br":"lyrics/example-post/pt-br.lrc"}
  },
  "body": "<!-- lyrics-player -->"
}
```

Correct the source-language SRT against the audio before translating. Check names, overlapping speakers, negations and long silences. Mark genuinely unintelligible speech. Use the same cue boundaries in both languages. Keep original SRTs private unless requested.

Convert each track to UTF-8 LRC. Store the **text** under the exact paths in the document's shared `assets` object. Use total minutes, two-digit seconds and three decimal places. A new cue ends the previous one. Insert a bare end timestamp before silence and after the last caption. Do not duplicate a timestamp when two cues touch.

```json
{
  "lyrics/example-post/en.lrc": "[00:01.100]Good morning!\n[00:03.200]\n",
  "lyrics/example-post/pt-br.lrc": "[00:01.100]Bom dia!\n[00:03.200]\n"
}
```

The blog player starts with the page language below the picture. The + button adds the second language without replacing the first. Check both defaults, toggling, seeking, and silent gaps on mobile and desktop. Keep the music transcript and its controls out of video posts. Native YouTube fullscreen only includes the iframe. Verify an early, middle and late cue against the recording. Use a global offset only for consistent drift.

## Validate and publish

- Run the repository's `validateDocument(document)` from `supabase/functions/publishing-api/validation.mjs`. Check that both tracks parse and pair with `parseLrc(text, true)` and `alignLyrics`. Use distinct asset paths for different posts.
- Follow the authenticated create or save, validate and publish sequence in the API guide. Stop at a draft unless publication is authorized. Use the saved revision. On conflict reread the draft. Keep tokens out of source, logs and chat.
- Check the latest public `content_manifest` and `content_document` for both entries and exact assets. Check the localized blog indexes and direct URLs at `/{locale}/blog/{slug}/`. Verify a fresh request returns 200 after Pages refreshes. Runtime publication and static deployment can finish at different times.
- Only frontend changes need a code release. Run `npm ci`, `npm run build`, and `npm test` on Node 24. Verify the release build and Pages deployment before reporting the URL as live.
