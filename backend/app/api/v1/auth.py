from typing import Annotated

from fastapi import APIRouter, Depends, status
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_audit_log_service, get_auth_service, get_current_user
from app.core.rate_limit import auth_rate_limiter
from app.db.database import get_db
from app.models.user import User
from app.schemas.auth import (
    LoginRequest,
    RefreshTokenRequest,
    TokenResponse,
    UserCreate,
)
from app.schemas.user import UserResponse
from app.services.audit_log_service import AuditLogService
from app.services.auth_service import AuthService


router = APIRouter(prefix="/auth", tags=["Authentication"])


class LogoutResponse(BaseModel):
    success: bool
    message: str


@router.post(
    "/register",
    response_model=UserResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(auth_rate_limiter)],
)
async def register(
    request: UserCreate,
    db: Annotated[AsyncSession, Depends(get_db)],
    auth_service: Annotated[AuthService, Depends(get_auth_service)],
    audit_service: Annotated[AuditLogService, Depends(get_audit_log_service)],
) -> UserResponse:
    """
    Register a new user.
    """
    user = await auth_service.register(db, request)
    await audit_service.record_event(
        db,
        action="REGISTER",
        entity_type="user",
        user_id=user.id,
        entity_id=user.id,
    )
    return UserResponse.model_validate(user)


@router.post(
    "/login",
    response_model=TokenResponse,
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(auth_rate_limiter)],
)
async def login(
    request: LoginRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    auth_service: Annotated[AuthService, Depends(get_auth_service)],
    audit_service: Annotated[AuditLogService, Depends(get_audit_log_service)],
) -> TokenResponse:
    """
    Authenticate user and return access and refresh tokens.
    """
    user = await auth_service.authenticate_user(db, request.email, request.password)
    access_token = auth_service.create_access_token_for_user(user)
    refresh_token = auth_service.create_refresh_token_for_user(user)

    await audit_service.record_event(
        db,
        action="LOGIN",
        entity_type="user",
        user_id=user.id,
        entity_id=user.id,
    )

    return TokenResponse(
        access_token=access_token,
        refresh_token=refresh_token,
    )


@router.post(
    "/refresh",
    response_model=TokenResponse,
    status_code=status.HTTP_200_OK,
)
async def refresh(
    request: RefreshTokenRequest,
    db: Annotated[AsyncSession, Depends(get_db)],
    auth_service: Annotated[AuthService, Depends(get_auth_service)],
) -> TokenResponse:
    """
    Refresh access token using a valid refresh token.
    """
    access_token = await auth_service.refresh_access_token(db, request.refresh_token)

    return TokenResponse(
        access_token=access_token,
        refresh_token=request.refresh_token,
    )


@router.post(
    "/logout",
    response_model=LogoutResponse,
    status_code=status.HTTP_200_OK,
)
async def logout(
    current_user: Annotated[User, Depends(get_current_user)],
    db: Annotated[AsyncSession, Depends(get_db)],
    audit_service: Annotated[AuditLogService, Depends(get_audit_log_service)],
) -> LogoutResponse:
    """
    Record an audit log event for user logout.
    """
    await audit_service.record_event(
        db,
        action="LOGOUT",
        entity_type="user",
        user_id=current_user.id,
        entity_id=current_user.id,
    )
    return LogoutResponse(success=True, message="Logged out")
