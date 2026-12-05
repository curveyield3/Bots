# SPDX-License-Identifier: GPL-3.0-only
# In-memory adaptation of J-Rios/TLG_JoinCaptchaBot's image generation call.
# Intended only for a local fixture, not an HTTP service.
import base64
import io
import json
import secrets

from multicolorcaptcha import CaptchaGenerator


def render():
    captcha = CaptchaGenerator(2).gen_captcha_image(4, "nums", bool(secrets.randbits(1)))
    buffer = io.BytesIO()
    captcha["image"].save(buffer, "PNG")
    return {"answer": captcha["characters"],
            "png_b64": base64.b64encode(buffer.getvalue()).decode("ascii")}


if __name__ == "__main__":
    print(json.dumps(render()))
