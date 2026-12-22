import { deriveStormRiskAssessment } from '../../lib/weather'
import { Card, WeatherIcon } from '../ui'

const HOURS = 6

/** The weather now and in the next hours. */
export const WeatherCard = ({ weather }) => {
  const { current, hourly = [] } = weather
  const storm = deriveStormRiskAssessment(hourly, current)
  return (
    <Card>
      <h2 className="text-h3 font-semibold">Weather</h2>
      <p className="mt-2 flex items-center gap-3">
        <WeatherIcon
          condition={current.condition}
          weatherCode={current.weather_code}
          isDay={current.is_day}
          size={28}
        />
        <span>
          <strong className="font-semibold tabular-nums">
            {Math.round(current.temperature)}°C, {current.condition.toLowerCase()}
          </strong>
          <span className="block text-sm tabular-nums text-salvus-text-secondary">
            Wind {Math.round(current.wind_speed)} km/h, gusts {Math.round(current.wind_gusts)} km/h
          </span>
        </span>
      </p>
      {storm && (
        <p className="mt-3 text-sm font-medium text-salvus-warning-text">
          Thunderstorm possible, {storm.expectedWindow}. Stay indoors.
        </p>
      )}
      {hourly.length > 0 && (
        <table className="mt-4 w-full text-left text-sm tabular-nums">
          <caption className="sr-only">The next hours</caption>
          <thead className="text-salvus-text-secondary">
            <tr>
              <th className="pr-3 pb-1 font-medium">Time</th>
              <th className="pr-3 pb-1 font-medium">Temp.</th>
              <th className="pr-3 pb-1 font-medium">Rain</th>
              <th className="pb-1 font-medium">Wind</th>
            </tr>
          </thead>
          <tbody>
            {hourly.slice(0, HOURS).map((hour) => (
              <tr key={hour.time_iso} className="border-t border-salvus-border">
                <td className="py-1.5">{hour.time}</td>
                <td>{Math.round(hour.temperature)}°</td>
                <td>{hour.precipitation_probability}%</td>
                <td>{Math.round(hour.wind_speed)} km/h</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="mt-3 text-sm text-salvus-text-secondary">From Open-Meteo</p>
    </Card>
  )
}

export default WeatherCard
