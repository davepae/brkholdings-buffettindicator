from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")

    fmp_api_key: str = ""
    data_dir: Path = ROOT / "data"
    # Daily proxy used to carry the last official quarterly market cap forward.
    daily_proxy: str = "^GSPC"
    # How long cached market data is considered fresh (hours).
    cache_ttl_hours: float = 12.0

    @property
    def db_path(self) -> Path:
        return self.data_dir / "buffett.duckdb"


settings = Settings()
