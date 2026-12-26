import pytest
from datetime import datetime, timedelta, timezone

import jwt
from app.core.config import settings
from app.core.security import ExpiredSignatureError, JWTError
from app.core.security import (
    get_password_hash,
    verify_password,
    create_access_token,
    create_refresh_token,
    decode_access_token,
    decode_refresh_token,
)


def test_password_hashing():
    password = "supersecretpassword123!"
    hashed = get_password_hash(password)
    
    assert hashed != password
    assert len(hashed) > 20
    assert hashed.startswith("$2")  # bcrypt prefix


def test_password_verification():
    password = "supersecretpassword123!"
    hashed = get_password_hash(password)
    
    assert verify_password(password, hashed) is True
    assert verify_password("wrongpassword", hashed) is False


def test_create_access_token():
    subject = "user123"
    token = create_access_token(subject=subject)
    
    assert isinstance(token, str)
    assert len(token) > 20
    
    # decode the token to verify claims
    payload = decode_access_token(token)
    assert payload["sub"] == subject
    assert payload["type"] == "access"
    assert "exp" in payload


def test_create_refresh_token():
    subject = "user123"
    token = create_refresh_token(subject=subject)
    
    assert isinstance(token, str)
    
    # decode the token to verify claims
    payload = decode_refresh_token(token)
    assert payload["sub"] == subject
    assert payload["type"] == "refresh"


def test_decode_access_token_valid():
    subject = "user123"
    token = create_access_token(subject=subject, expires_delta=timedelta(minutes=5))
    
    payload = decode_access_token(token)
    assert payload["sub"] == subject


def test_decode_access_token_expired():
    subject = "user123"
    # Create an already expired token by passing a negative timedelta
    token = create_access_token(subject=subject, expires_delta=timedelta(minutes=-5))
    
    with pytest.raises(ExpiredSignatureError):
        decode_access_token(token)


def test_decode_access_token_invalid():
    invalid_token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.invalid.signature"
    with pytest.raises(JWTError):
        decode_access_token(invalid_token)


def test_decode_access_token_rejects_refresh_token():
    subject = "user123"
    # Create a refresh token
    token = create_refresh_token(subject=subject)
    
    # Attempting to decode it as an access token should fail
    with pytest.raises(JWTError, match="Invalid token type"):
        decode_access_token(token)


def test_decode_refresh_token_valid():
    subject = "user123"
    token = create_refresh_token(subject=subject, expires_delta=timedelta(minutes=5))
    
    payload = decode_refresh_token(token)
    assert payload["sub"] == subject


def test_decode_refresh_token_expired():
    subject = "user123"
    token = create_refresh_token(subject=subject, expires_delta=timedelta(minutes=-5))
    
    with pytest.raises(ExpiredSignatureError):
        decode_refresh_token(token)


def test_decode_refresh_token_rejects_access_token():
    subject = "user123"
    token = create_access_token(subject=subject)
    
    with pytest.raises(JWTError, match="Invalid token type"):
        decode_refresh_token(token)

@pytest.mark.parametrize("token_type,decode", [
    ("access", decode_access_token),
    ("refresh", decode_refresh_token),
])
@pytest.mark.parametrize("claim", ["exp", "sub", "type"])
def test_decode_requires_claims(monkeypatch, token_type, decode, claim):
    monkeypatch.setattr(settings, "ALGORITHM", "HS256")
    monkeypatch.setattr(settings, "SECRET_KEY", "a" * 64)
    payload = {
        "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        "sub": "test-user",
        "type": token_type,
    }
    del payload[claim]
    token = jwt.encode(payload, settings.SECRET_KEY, algorithm="HS256")
    with pytest.raises(JWTError):
        decode(token)


@pytest.mark.parametrize("token_type,decode", [
    ("access", decode_access_token),
    ("refresh", decode_refresh_token),
])
@pytest.mark.parametrize("key,algorithm", [("b" * 64, "HS256"), ("a" * 64, "HS384")])
def test_decode_rejects_invalid_signature_or_algorithm(monkeypatch, token_type, decode, key, algorithm):
    monkeypatch.setattr(settings, "ALGORITHM", "HS256")
    monkeypatch.setattr(settings, "SECRET_KEY", "a" * 64)
    payload = {
        "exp": datetime.now(timezone.utc) + timedelta(minutes=5),
        "sub": "test-user",
        "type": token_type,
    }
    token = jwt.encode(payload, key, algorithm=algorithm)
    with pytest.raises(JWTError):
        decode(token)
