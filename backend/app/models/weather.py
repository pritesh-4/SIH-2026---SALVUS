"""Weather conditions and forecasts."""

from __future__ import annotations

from pydantic import BaseModel, Field

from app.models.hazard import AlertProvenance, SourceStatus, ThunderstormRisk


class WeatherCondition(BaseModel):
    """Normalized real-time environmental and weather observations."""

    temperature: float = Field(description="Current temperature in Celsius")
    feels_like: float = Field(description="Apparent temperature in Celsius")
    condition: str = Field(description="Human-friendly weather condition text")
    weather_code: int = Field(description="Standard WMO weather code")
    precipitation: float = Field(default=0.0, description="Precipitation rate in mm/h")
    rain: float = Field(default=0.0, description="Rain amount in mm/h")
    showers: float = Field(default=0.0, description="Showers amount in mm/h")
    precipitation_probability: int = Field(
        default=0, ge=0, le=100, description="Precipitation probability percentage"
    )
    humidity: int = Field(default=0, ge=0, le=100, description="Relative humidity percentage")
    wind_speed: float = Field(default=0.0, description="Wind speed in km/h")
    wind_direction: float = Field(default=0.0, description="Wind direction in degrees")
    wind_gusts: float = Field(default=0.0, description="Wind gusts in km/h")
    wind_gust: float | None = None
    thunderstorm_risk: ThunderstormRisk = ThunderstormRisk.NONE
    is_thunderstorm_derived: bool = True
    cape: float | None = None
    visibility_km: float = Field(default=10.0, description="Horizontal visibility in kilometers")
    visibility: float | None = None
    uv_index: float = Field(default=0.0, description="UV exposure index")
    is_day: int = Field(default=1, description="1 if daytime, 0 if nighttime")
    sunrise: str | None = None
    sunset: str | None = None
    observed_at: str = Field(description="ISO timestamp of observation")
    forecast_updated_at: str | None = None
    source: str = "Open-Meteo Weather Service"
    provenance: AlertProvenance = AlertProvenance.LIVE
    summary: str = Field(description="Human-centric contextual situation summary")


class HourlyForecastItem(BaseModel):
    """Near-term hourly forecast data point."""

    time: str = Field(description="Display time label e.g. 14:00")
    time_iso: str = Field(description="ISO timestamp of forecast interval")
    temperature: float = Field(description="Forecast temperature in Celsius")
    condition: str = Field(description="Human-friendly condition text")
    weather_code: int = Field(description="Standard WMO weather code")
    precipitation: float = Field(default=0.0, description="Precipitation in mm")
    precipitation_probability: int = Field(
        default=0, ge=0, le=100, description="Precipitation chance %"
    )
    wind_speed: float = Field(default=0.0, description="Wind speed in km/h")


class DailyForecastSummary(BaseModel):
    """Daily forecast summary metrics."""

    max_temp: float = Field(description="Maximum temperature in Celsius")
    min_temp: float = Field(description="Minimum temperature in Celsius")
    max_precipitation_probability: int = Field(default=0, ge=0, le=100)
    max_uv_index: float = Field(default=0.0)
    sunrise: str | None = None
    sunset: str | None = None


class WeatherIntelligenceResponse(BaseModel):
    """Comprehensive weather and environmental telemetry response."""

    success: bool = True
    current: WeatherCondition
    hourly: list[HourlyForecastItem] = Field(default_factory=list)
    daily: DailyForecastSummary | None = None
    status: SourceStatus = SourceStatus.AVAILABLE
    freshness: str = "LIVE"
    data_provenance: str = "LIVE"
    latitude: float
    longitude: float
    observed_at: str
    evaluated_at: str
    error: str | None = None
