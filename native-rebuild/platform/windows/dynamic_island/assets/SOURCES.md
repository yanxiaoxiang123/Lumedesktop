# Silkdesk island navigation assets

`lume-mark-white.svg` is the simplified Silkdesk ribbon without its porcelain
background. Its transparent white PNG is rendered at 256 × 256 for native
navigation. The historical resource filename is unchanged.

`tool-clipboard.svg` and `tool-files.svg` are Lume's clipboard and file-staging
navigation drawings. Their PNGs are rendered at 128 × 128; inactive variants
retain the same artwork with reduced alpha. No external project assets are used.

Regenerate the PNGs with `tools/render-island-tool-icons.mjs` and an installed
`sharp` module (`LUME_SHARP_MODULE` may point to its module directory).
`island_assets.rc` embeds the five PNGs used by the native navigation.
