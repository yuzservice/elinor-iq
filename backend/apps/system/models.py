from django.db import models


class BrandingConfig(models.Model):
    """Singleton (pk=1) UI branding for login page, sidebar, and mobile header."""

    DEFAULT_EYEBROW = "ELINOR BOUTIQUE"
    DEFAULT_HEADER_TITLE = "هوش فروشگاهی"
    DEFAULT_LOGIN_TITLE = "ورود به هوش خرده‌فروشی"
    DEFAULT_LOGIN_SUBTITLE = "فضای آرام مدیریت الینور. فقط برای تیم داخلی."
    DEFAULT_LOGO_TEXT = "E"

    brand_eyebrow = models.CharField(max_length=80, blank=True, default=DEFAULT_EYEBROW)
    header_title = models.CharField(max_length=80, blank=True, default=DEFAULT_HEADER_TITLE)
    login_title = models.CharField(max_length=120, blank=True, default=DEFAULT_LOGIN_TITLE)
    login_subtitle = models.CharField(max_length=255, blank=True, default=DEFAULT_LOGIN_SUBTITLE)
    logo_text = models.CharField(max_length=4, blank=True, default=DEFAULT_LOGO_TEXT)
    logo_data_url = models.TextField(blank=True, default="")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "system_branding_config"

    def as_dict(self):
        return {
            "brand_eyebrow": self.brand_eyebrow or self.DEFAULT_EYEBROW,
            "header_title": self.header_title or self.DEFAULT_HEADER_TITLE,
            "login_title": self.login_title or self.DEFAULT_LOGIN_TITLE,
            "login_subtitle": self.login_subtitle or self.DEFAULT_LOGIN_SUBTITLE,
            "logo_text": self.logo_text or self.DEFAULT_LOGO_TEXT,
            "logo_data_url": self.logo_data_url or "",
        }
