from abc import ABC, abstractmethod
import random
import time
from typing import Any

import httpx
from tenacity import retry, retry_if_exception_type, stop_after_attempt, wait_exponential

from scraper.models import NormalizedJob


class RetryableHTTPError(Exception):
    """Raised for HTTP 429 and 5xx responses that should be retried."""


class BaseAdapter(ABC):
    USER_AGENT = "PersonalJobAggregator/0.1 (+https://github.com/local/job-aggregator)"

    def __init__(self, timeout: float = 30.0) -> None:
        self.client = httpx.Client(
            headers={"User-Agent": self.USER_AGENT},
            timeout=timeout,
            follow_redirects=True,
        )

    def close(self) -> None:
        self.client.close()

    def __enter__(self) -> "BaseAdapter":
        return self

    def __exit__(self, *args: object) -> None:
        self.close()

    def polite_sleep(self) -> None:
        time.sleep(random.uniform(1.0, 2.0))

    @retry(
        retry=retry_if_exception_type((RetryableHTTPError, httpx.TransportError)),
        wait=wait_exponential(multiplier=1, min=1, max=16),
        stop=stop_after_attempt(4),
        reraise=True,
    )
    def get_json(
        self,
        url: str,
        params: dict[str, Any] | list[tuple[str, Any]] | None = None,
        headers: dict[str, str] | None = None,
    ) -> Any:
        response = self.client.get(url, params=params, headers=headers)
        if response.status_code == 429 or response.status_code >= 500:
            raise RetryableHTTPError(f"HTTP {response.status_code} for {url}")
        response.raise_for_status()
        return response.json()

    @retry(
        retry=retry_if_exception_type((RetryableHTTPError, httpx.TransportError)),
        wait=wait_exponential(multiplier=1, min=1, max=16),
        stop=stop_after_attempt(4),
        reraise=True,
    )
    def get_text(
        self,
        url: str,
        params: dict[str, Any] | list[tuple[str, Any]] | None = None,
        headers: dict[str, str] | None = None,
    ) -> str:
        response = self.client.get(url, params=params, headers=headers)
        if response.status_code == 429 or response.status_code >= 500:
            raise RetryableHTTPError(f"HTTP {response.status_code} for {url}")
        response.raise_for_status()
        return response.text

    @retry(
        retry=retry_if_exception_type((RetryableHTTPError, httpx.TransportError)),
        wait=wait_exponential(multiplier=1, min=1, max=16),
        stop=stop_after_attempt(4),
        reraise=True,
    )
    def post_json(
        self,
        url: str,
        json_body: dict[str, Any],
        headers: dict[str, str] | None = None,
    ) -> Any:
        response = self.client.post(url, json=json_body, headers=headers)
        if response.status_code == 429 or response.status_code >= 500:
            raise RetryableHTTPError(f"HTTP {response.status_code} for {url}")
        response.raise_for_status()
        return response.json()

    @abstractmethod
    def fetch_jobs(self, config: dict[str, Any]) -> list[NormalizedJob]:
        raise NotImplementedError