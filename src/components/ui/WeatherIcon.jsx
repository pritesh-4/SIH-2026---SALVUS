import {
  Sun,
  Moon,
  Cloud,
  CloudSun,
  CloudMoon,
  CloudRain,
  CloudDrizzle,
  CloudLightning,
  CloudSnow,
  CloudFog,
} from 'lucide-react'

/**
 * Clean Lucide Weather Icon component
 * Replaces raw emoji weather symbols with crisp, accessible line icons.
 */
export const WeatherIcon = ({
  condition = '',
  weatherCode = 0,
  isDay = 1,
  size = 18,
  strokeWidth = 1.5,
  className = 'text-salvus-text-secondary',
}) => {
  const text = (condition || '').toLowerCase()

  if (text.includes('thunder') || [95, 96, 99].includes(weatherCode)) {
    return (
      <CloudLightning
        size={size}
        strokeWidth={strokeWidth}
        className={className}
        aria-hidden="true"
      />
    )
  }
  if (text.includes('heavy rain') || weatherCode === 65) {
    return (
      <CloudRain size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />
    )
  }
  if (
    text.includes('rain') ||
    text.includes('drizzle') ||
    text.includes('shower') ||
    [51, 53, 55, 61, 63, 80, 81, 82].includes(weatherCode)
  ) {
    return (
      <CloudDrizzle
        size={size}
        strokeWidth={strokeWidth}
        className={className}
        aria-hidden="true"
      />
    )
  }
  if (text.includes('snow') || [71, 73, 75, 77, 85, 86].includes(weatherCode)) {
    return (
      <CloudSnow size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />
    )
  }
  if (text.includes('fog') || [45, 48].includes(weatherCode)) {
    return (
      <CloudFog size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />
    )
  }
  if (text.includes('overcast') || weatherCode === 3) {
    return <Cloud size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />
  }
  if (text.includes('cloud') || text.includes('partly') || [1, 2].includes(weatherCode)) {
    return isDay ? (
      <CloudSun size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />
    ) : (
      <CloudMoon size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />
    )
  }

  return isDay ? (
    <Sun size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />
  ) : (
    <Moon size={size} strokeWidth={strokeWidth} className={className} aria-hidden="true" />
  )
}

export default WeatherIcon
