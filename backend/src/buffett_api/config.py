from pathlib import Path

from pydantic import AliasChoices, Field
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")

    # Read from FMP_API_KEY (e.g. in .env) or FMP_KEY (e.g. exported in ~/.zshenv).
    fmp_api_key: str = Field("", validation_alias=AliasChoices("FMP_API_KEY", "FMP_KEY"))
    alpaca_key_id: str = Field(
        "", validation_alias=AliasChoices("ALPACA_KEY_ID", "APCA_API_KEY_ID")
    )
    alpaca_secret_key: str = Field(
        "", validation_alias=AliasChoices("ALPACA_SECRET_KEY", "APCA_API_SECRET_KEY")
    )
    # Contact for SEC EDGAR's required User-Agent header.
    sec_user_agent: str = Field("", validation_alias=AliasChoices("SEC_USER_AGENT"))
    data_dir: Path = ROOT / "data"
    # Daily proxy used to carry the last official quarterly market cap forward.
    daily_proxy: str = "^GSPC"
    # How long cached market data is considered fresh (hours).
    cache_ttl_hours: float = 12.0

    @property
    def db_path(self) -> Path:
        return self.data_dir / "buffett.duckdb"


settings = Settings()
