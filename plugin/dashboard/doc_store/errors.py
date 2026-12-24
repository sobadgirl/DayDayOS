from __future__ import annotations


class DocStoreError(Exception):
    """A refusal with an HTTP-style status, so the plugin API and the command line report it the same way."""

    def __init__(self, message: str, status: int = 400):
        super().__init__(message)
        self.message = message
        self.status = status
