const LOCAL_RASTER = {
  "/images/face.jpg": { width: 1200, height: 1800, webp: [480, 860, 1200] },
  "/images/hero.jpg": { width: 1200, height: 800, webp: [480, 860, 1200] },
  "/images/model.jpg": { width: 1000, height: 667, webp: [480, 860, 1000] },
  "/images/brushes.jpg": { width: 900, height: 601, webp: [480, 860, 900] },
  "/images/portrait.jpg": { width: 800, height: 1200, webp: [480, 800] },
}

function normalize(src) {
  if (!src || typeof src !== "string") return ""
  return src.split("?")[0]
}

function webpSet(path, widths) {
  const stem = path.replace(/\.jpg$/i, "")
  return widths.map((width) => `${stem}-${width}.webp ${width}w`).join(", ")
}

export function localRaster(src) {
  return LOCAL_RASTER[normalize(src)] || null
}

export function optimizedBackground(src) {
  const meta = localRaster(src)
  if (!meta) return src
  const width = meta.webp.includes(860) ? 860 : meta.webp[meta.webp.length - 1]
  return `${normalize(src).replace(/\.jpg$/i, "")}-${width}.webp`
}

export function SmartImage({
  src,
  alt = "",
  className,
  width,
  height,
  priority = false,
  sizes = "(max-width: 430px) 100vw, 430px",
  ...rest
}) {
  const path = normalize(src)
  const meta = LOCAL_RASTER[path]
  const loading = priority ? "eager" : "lazy"
  const fetchPriority = priority ? "high" : "low"

  if (!meta) {
    return (
      <img
        src={src}
        alt={alt}
        className={className}
        width={width || 800}
        height={height || 800}
        loading={loading}
        decoding="async"
        fetchPriority={fetchPriority}
        {...rest}
      />
    )
  }

  const stem = path.replace(/\.jpg$/i, "")
  const heroWidth = meta.webp.includes(860) ? 860 : meta.webp[meta.webp.length - 1]
  return (
    <img
      src={priority ? `${stem}-${heroWidth}.webp` : path}
      srcSet={priority ? undefined : webpSet(path, meta.webp)}
      sizes={priority ? undefined : sizes}
      alt={alt}
      className={className}
      width={width || meta.width}
      height={height || meta.height}
      loading={loading}
      decoding="async"
      fetchPriority={fetchPriority}
      onError={(event) => {
        if (event.currentTarget.src.endsWith(".jpg")) return
        event.currentTarget.srcset = ""
        event.currentTarget.src = path
      }}
      {...rest}
    />
  )
}
