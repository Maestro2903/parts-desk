from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=("../.env", ".env"), extra="ignore")

    database_url: str = "postgresql://parts:parts@localhost:5433/parts"
    staff_api_token: str = ""
    proxy_secret: str = ""

    anthropic_api_key: str = ""
    extract_model: str = "claude-haiku-5-5"
    # Reads voice notes. Without it, customers are asked to type.
    elevenlabs_api_key: str = ""
    cf_account_id: str = ""
    cf_ai_token: str = ""

    # From Meta's app dashboard. WhatsApp stays off until all four are set.
    whatsapp_token: str = ""
    whatsapp_phone_number_id: str = ""
    whatsapp_app_secret: str = ""
    whatsapp_verify_token: str = ""
    whatsapp_api_version: str = "v27.0"
    # 360dialog's free test number: one phone, 25 replies. Used only while Meta's four are not set.
    whatsapp_sandbox_key: str = ""

    # Razorpay's API keys. Without them customers can still pay by UPI ID or cash.
    razorpay_key_id: str = ""
    razorpay_key_secret: str = ""
    # Twilio Verify, which texts customers the code they sign in with.
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_verify_sid: str = ""
    # Without Twilio, show the code on the screen. Turn this off for a real shop.
    show_codes: bool = True
    # Where customers order, pay and see bills. A hosted shop must set both addresses,
    # because a link to another shop's site opens nothing.
    chat_url: str = "http://chat.localhost:4321"

    # Alerts
    staff_url: str = "http://localhost:4321"
    alert_order_minutes: int = 30

    # Fill the demo with made-up past orders. Turn this off for a real shop.
    sample_history: bool = True

    # The demo link is public, so every limit below protects the bill.
    messages_per_minute: int = 10
    messages_per_day: int = 60
    all_messages_per_day: int = 1000
    model_calls_per_day: int = 500
    media_per_day: int = 100  # voice notes and photos read
    sessions_per_hour_per_ip: int = 20
    codes_per_day: int = 200  # each text costs money
    wrong_passwords_per_ip: int = 10


@lru_cache
def get_settings() -> Settings:
    return Settings()
