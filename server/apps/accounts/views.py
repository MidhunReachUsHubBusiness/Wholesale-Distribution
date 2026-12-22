from django.conf import settings
from django.core.mail import send_mail
from django.utils import timezone
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import TokenError
from rest_framework_simplejwt.tokens import RefreshToken

from apps.core.services import get_or_create_platform_settings
from apps.tenancy.models import BusinessMembership
from apps.tenancy.serializers import UserBusinessMembershipSerializer
from shared.exceptions import AppBaseException
from shared.storage.service import SupabaseStorageService

from .authentication import _enforce_csrf
from .cookies import clear_auth_cookies, set_auth_cookies
from .models import EmailVerificationCode, User
from .serializers import (
    ChangePasswordSerializer,
    ForgotPasswordSerializer,
    LoginSerializer,
    RegisterSerializer,
    ResendVerificationSerializer,
    ResetPasswordSerializer,
    UpdateProfileSerializer,
    UserSerializer,
    VerifyEmailSerializer,
)
from .services import (
    authenticate_user_credentials,
    complete_password_reset,
    initiate_password_reset,
    issue_jwt_pair,
    register_user_account,
    revoke_all_user_refresh_tokens,
    verify_user_email,
)


class RegisterView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['Auth'],
        request=RegisterSerializer,
        responses={
            201: inline_serializer(
                'RegisterResponse',
                fields={
                    'user': UserSerializer(),
                    'verification_required': drf_serializers.BooleanField(),
                    'message': drf_serializers.CharField(),
                },
            )
        },
    )
    def post(self, request: Request) -> Response:
        platform_settings = get_or_create_platform_settings()
        if not platform_settings.allow_self_registration:
            raise AppBaseException(
                'Self-registration is currently disabled by platform administration.',
                code='SELF_REGISTRATION_DISABLED',
                status_code=403,
            )

        serializer = RegisterSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user, _ = register_user_account(serializer.validated_data)
        verification_required = platform_settings.require_email_verification
        if not verification_required and not user.email_verified:
            user.email_verified = True
            user.save(update_fields=['email_verified', 'updated_at'])

        return Response(
            {
                'user': UserSerializer(user).data,
                'verification_required': verification_required,
                'message': (
                    'Account created. Check your email for the 6-digit verification code.'
                    if verification_required
                    else 'Account created successfully.'
                ),
            },
            status=status.HTTP_201_CREATED,
        )


class VerifyEmailView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['Auth'],
        request=VerifyEmailSerializer,
        responses={
            200: inline_serializer(
                'VerifyEmailResponse',
                fields={
                    'user': UserSerializer(),
                    'access_token': drf_serializers.CharField(),
                },
            )
        },
    )
    def post(self, request: Request) -> Response:
        serializer = VerifyEmailSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = verify_user_email(
            email=serializer.validated_data['email'],
            code=serializer.validated_data['code'],
        )
        access_token, refresh_token = issue_jwt_pair(user)
        resp = Response(
            {
                'user': UserSerializer(user).data,
                'access_token': access_token,
            },
            status=status.HTTP_200_OK,
        )
        set_auth_cookies(request, resp, access_token, refresh_token, remember_me=True)
        return resp


class ResendVerificationView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['Auth'],
        request=ResendVerificationSerializer,
        responses={
            200: inline_serializer(
                'MessageResponse',
                fields={'message': drf_serializers.CharField()},
            )
        },
    )
    def post(self, request: Request) -> Response:
        serializer = ResendVerificationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data['email'].strip().lower()
        user = User.objects.filter(email__iexact=email, email_verified=False).first()
        if user is not None:
            _, raw_code = EmailVerificationCode.issue_for_user(user)
            send_mail(
                subject='New verification code - Vantix Wholesale OS',
                message=f'Your new email verification code is: {raw_code}',
                from_email=settings.DEFAULT_FROM_EMAIL,
                recipient_list=[user.email],
                fail_silently=True,
            )
        return Response(
            {'message': 'If your account awaits verification, a new verification code has been sent.'},
            status=status.HTTP_200_OK,
        )


class LoginView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['Auth'],
        request=LoginSerializer,
        responses={
            200: inline_serializer(
                'LoginResponse',
                fields={
                    'user': UserSerializer(),
                    'access_token': drf_serializers.CharField(),
                },
            )
        },
    )
    def post(self, request: Request) -> Response:
        serializer = LoginSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = authenticate_user_credentials(
            email=serializer.validated_data['email'],
            password=serializer.validated_data['password'],
        )
        remember_me = bool(serializer.validated_data.get('remember_me', True))
        access_token, refresh_token = issue_jwt_pair(user)
        resp = Response(
            {
                'user': UserSerializer(user).data,
                'access_token': access_token,
            },
            status=status.HTTP_200_OK,
        )
        set_auth_cookies(request, resp, access_token, refresh_token, remember_me=remember_me)
        return resp


class LogoutView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['Auth'],
        request=None,
        responses={
            200: inline_serializer(
                'LogoutResponse',
                fields={'success': drf_serializers.BooleanField()},
            )
        },
    )
    def post(self, request: Request) -> Response:
        refresh_cookie_name = getattr(settings, 'JWT_AUTH_REFRESH_COOKIE', 'vantix_refresh')
        raw_refresh = request.COOKIES.get(refresh_cookie_name)
        if raw_refresh:
            _enforce_csrf(request)
            try:
                token = RefreshToken(raw_refresh)
                token.blacklist()
            except TokenError:
                pass
        resp = Response({'success': True}, status=status.HTTP_200_OK)
        clear_auth_cookies(resp)
        return resp


class TokenRefreshView(APIView):
    """
    Rotates the HttpOnly refresh cookie and returns a new short-lived access token.
    Refresh tokens are never returned to or accepted from JavaScript bodies.
    """

    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['Auth'],
        request=None,
        responses={
            200: inline_serializer(
                'TokenRefreshResponse',
                fields={'access_token': drf_serializers.CharField()},
            )
        },
    )
    def post(self, request: Request) -> Response:
        refresh_cookie_name = getattr(settings, 'JWT_AUTH_REFRESH_COOKIE', 'vantix_refresh')
        raw_refresh = request.COOKIES.get(refresh_cookie_name)
        if not raw_refresh:
            return Response(
                {'code': 'REFRESH_TOKEN_MISSING', 'message': 'Session refresh token not found.'},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        _enforce_csrf(request)

        try:
            old_refresh = RefreshToken(raw_refresh)
            user_id = old_refresh.get('user_id')
            user = User.objects.filter(id=user_id, is_active=True, status=User.Status.ACTIVE).first()
            if user is None:
                return Response(
                    {'code': 'USER_UNAVAILABLE', 'message': 'Account is no longer active.'},
                    status=status.HTTP_401_UNAUTHORIZED,
                )
            old_refresh.blacklist()
            new_access, new_refresh = issue_jwt_pair(user)
        except TokenError:
            resp = Response(
                {'code': 'SESSION_EXPIRED', 'message': 'Refresh token is invalid or expired.'},
                status=status.HTTP_401_UNAUTHORIZED,
            )
            clear_auth_cookies(resp)
            return resp

        resp = Response({'access_token': new_access}, status=status.HTTP_200_OK)
        set_auth_cookies(request, resp, new_access, new_refresh, remember_me=True)
        return resp


class MeView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=['Auth'],
        responses={
            200: inline_serializer(
                'AuthMeResponse',
                fields={
                    'user': UserSerializer(),
                    'memberships': UserBusinessMembershipSerializer(many=True),
                },
            )
        },
    )
    def get(self, request: Request) -> Response:
        memberships = (
            BusinessMembership.objects.select_related('tenant', 'role')
            .prefetch_related('role__role_permissions__permission')
            .filter(user=request.user, status=BusinessMembership.Status.ACTIVE)
        )
        return Response(
            {
                'user': UserSerializer(request.user).data,
                'memberships': UserBusinessMembershipSerializer(memberships, many=True).data,
            },
            status=status.HTTP_200_OK,
        )


class ProfileView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(tags=['Auth'], request=UpdateProfileSerializer, responses={200: UserSerializer})
    def patch(self, request: Request) -> Response:
        serializer = UpdateProfileSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        user: User = request.user

        if data.get('first_name'):
            user.first_name = data['first_name'].strip()
            user.last_name = str(data.get('last_name') or '').strip()
        elif data.get('full_name'):
            user.full_name = data['full_name']

        if 'phone' in data:
            user.phone = data['phone'].strip()
        if 'avatar_url' in data:
            user.avatar_url = data['avatar_url'].strip()

        user.save()
        return Response(UserSerializer(user).data, status=status.HTTP_200_OK)


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        tags=['Auth'],
        request=ChangePasswordSerializer,
        responses={
            200: inline_serializer(
                'ChangePasswordResponse',
                fields={'message': drf_serializers.CharField()},
            )
        },
    )
    def post(self, request: Request) -> Response:
        serializer = ChangePasswordSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        user: User = request.user
        user.set_password(serializer.validated_data['new_password'])
        user.password_changed_at = timezone.now()
        user.save(update_fields=['password', 'password_changed_at', 'updated_at'])
        revoke_all_user_refresh_tokens(user)
        return Response({'message': 'Password updated successfully.'}, status=status.HTTP_200_OK)


class ForgotPasswordView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['Auth'],
        request=ForgotPasswordSerializer,
        responses={
            200: inline_serializer(
                'ForgotPasswordResponse',
                fields={'message': drf_serializers.CharField()},
            )
        },
    )
    def post(self, request: Request) -> Response:
        serializer = ForgotPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        initiate_password_reset(email=serializer.validated_data['email'])
        return Response(
            {
                'message': (
                    'If an account exists for that email, password reset instructions have been sent.'
                )
            },
            status=status.HTTP_200_OK,
        )


class ResetPasswordView(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    @extend_schema(
        tags=['Auth'],
        request=ResetPasswordSerializer,
        responses={
            200: inline_serializer(
                'ResetPasswordResponse',
                fields={'message': drf_serializers.CharField()},
            )
        },
    )
    def post(self, request: Request) -> Response:
        serializer = ResetPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        complete_password_reset(
            raw_token=serializer.validated_data['token'],
            new_password=serializer.validated_data['password'],
        )
        return Response({'message': 'Password has been reset successfully.'}, status=status.HTTP_200_OK)


class AvatarUploadView(APIView):
    """Upload authenticated user's profile avatar directly to Supabase Storage (`business-public`)."""

    permission_classes = [IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]

    @extend_schema(
        tags=['Auth'],
        operation_id='auth_avatar_upload',
        request=inline_serializer(
            'AvatarUploadRequest',
            fields={'file': drf_serializers.ImageField()},
        ),
        responses={200: UserSerializer},
    )
    def post(self, request: Request) -> Response:
        uploaded = request.FILES.get('file')
        if uploaded is None:
            raise AppBaseException('No image file supplied.', code='FILE_REQUIRED', status_code=400)

        svc = SupabaseStorageService()
        meta = svc.upload_file(
            tenant_id=f'user-{request.user.id}',
            category='employees',
            filename=uploaded.name,
            file_obj=uploaded,
            content_type=getattr(uploaded, 'content_type', '') or 'application/octet-stream',
            uploaded_by_id=str(request.user.id),
            associated_model='accounts.User',
            associated_object_id=str(request.user.id),
            visibility='public',
        )
        public_url = svc.get_public_url(bucket=meta.storage_bucket, path=meta.storage_path)
        request.user.avatar_file_id = meta.id
        request.user.avatar_url = public_url
        request.user.save(update_fields=['avatar_file_id', 'avatar_url', 'updated_at'])
        return Response(UserSerializer(request.user).data, status=status.HTTP_200_OK)
