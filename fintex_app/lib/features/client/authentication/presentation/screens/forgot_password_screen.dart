import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../services/api_service.dart';
import '../widgets/auth_error_banner.dart';
import '../widgets/auth_text_field.dart';
import '../widgets/login_submit_button.dart';
import '../widgets/password_visibility_toggle.dart';

class ForgotPasswordScreen extends StatefulWidget {
  final String? initialEmail;

  const ForgotPasswordScreen({super.key, this.initialEmail});

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> {
  final _emailController = TextEditingController();
  final _otpController = TextEditingController();
  final _newPasswordController = TextEditingController();
  final _confirmPasswordController = TextEditingController();

  int _step = 1; // 1 = Email, 2 = OTP, 3 = New Password
  bool _loading = false;
  String? _error;
  String _maskedEmail = '';
  String _demoOtp = '';
  String _resetToken = '';
  bool _obscureNew = true;
  bool _obscureConfirm = true;

  @override
  void initState() {
    super.initState();
    if (widget.initialEmail != null && widget.initialEmail!.contains('@')) {
      _emailController.text = widget.initialEmail!.trim();
    }
  }

  @override
  void dispose() {
    _emailController.dispose();
    _otpController.dispose();
    _newPasswordController.dispose();
    _confirmPasswordController.dispose();
    super.dispose();
  }

  Future<void> _sendOtp() async {
    final email = _emailController.text.trim();
    if (email.isEmpty || !email.contains('@')) {
      setState(() => _error = 'Please enter a valid email address.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await ApiService.forgotPassword(email);
    if (!mounted) return;
    setState(() => _loading = false);
    if (res['success'] == true) {
      setState(() {
        _maskedEmail = (res['maskedEmail'] ?? email).toString();
        _demoOtp = (res['demoOtp'] ?? '').toString();
        _otpController.clear();
        _step = 2;
      });
    } else {
      setState(() => _error = (res['error'] ?? 'Failed to send OTP').toString());
    }
  }

  Future<void> _verifyOtp() async {
    final email = _emailController.text.trim();
    final otp = _otpController.text.trim();
    if (otp.length < 4) {
      setState(() => _error = 'Please enter the 6-digit OTP code.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await ApiService.verifyForgotPasswordOtp(email, otp);
    if (!mounted) return;
    setState(() => _loading = false);
    if (res['success'] == true) {
      setState(() {
        _resetToken = (res['resetToken'] ?? '').toString();
        _step = 3;
      });
    } else {
      setState(() => _error = (res['error'] ?? 'Invalid OTP code').toString());
    }
  }

  Future<void> _resetPassword() async {
    final email = _emailController.text.trim();
    final newPass = _newPasswordController.text;
    final confirmPass = _confirmPasswordController.text;
    if (newPass.length < 8) {
      setState(() => _error = 'Password must be at least 8 characters.');
      return;
    }
    if (newPass != confirmPass) {
      setState(() => _error = 'Passwords do not match.');
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await ApiService.resetForgotPassword(
      email: email,
      resetToken: _resetToken,
      newPassword: newPass,
    );
    if (!mounted) return;
    setState(() => _loading = false);
    if (res['success'] == true) {
      AppSnackbar.success(context, AppSnackbar.tr('Password changed successfully. Please log in.', 'Passwort erfolgreich geändert. Bitte melden Sie sich an.'));
      Navigator.of(context).pop(true);
    } else {
      setState(() => _error = (res['error'] ?? 'Failed to change password').toString());
    }
  }

  @override
  Widget build(BuildContext context) {
    final isDe = Tr.languageNotifier.value == 'de';
    final title = _step == 1
        ? (isDe ? 'Passwort vergessen' : 'Forgot Password')
        : _step == 2
            ? (isDe ? 'OTP bestätigen' : 'Verify OTP')
            : (isDe ? 'Neues Passwort' : 'New Password');

    final subtitle = _step == 1
        ? (isDe
            ? 'Geben Sie Ihre E-Mail-Adresse ein, um einen OTP-Code zu erhalten.'
            : 'Enter your email address to receive a one-time OTP code.')
        : _step == 2
            ? (isDe
                ? 'Geben Sie den 6-stelligen Code ein, der an $_maskedEmail gesendet wurde.'
                : 'Enter the 6-digit OTP code sent to $_maskedEmail.')
            : (isDe
                ? 'Legen Sie Ihr neues Passwort fest (mindestens 8 Zeichen).'
                : 'Enter your new password (minimum 8 characters).');

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        iconTheme: const IconThemeData(color: AppColors.textPrimary),
        title: Text(
          title,
          style: const TextStyle(color: AppColors.textPrimary, fontWeight: FontWeight.w800, fontSize: 17),
        ),
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: AppColors.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  'Step $_step of 3',
                  style: const TextStyle(color: AppColors.primary, fontSize: 12, fontWeight: FontWeight.w700),
                ),
                const SizedBox(height: 6),
                Text(
                  subtitle,
                  style: const TextStyle(color: AppColors.textSecondary, fontSize: 13.5, height: 1.4),
                ),
                const SizedBox(height: 18),

                if (_error != null) ...[
                  AuthErrorBanner(message: _error!),
                  const SizedBox(height: 14),
                ],

                if (_step == 1) ...[
                  AuthTextField(
                    controller: _emailController,
                    labelText: isDe ? 'E-Mail-Adresse' : 'Email Address',
                    hintText: 'client@example.de',
                    prefixIcon: Icons.email_outlined,
                    onSubmitted: (_) => _sendOtp(),
                  ),
                  const SizedBox(height: 20),
                  LoginSubmitButton(
                    label: isDe ? 'OTP senden' : 'Send OTP',
                    isLoading: _loading,
                    onPressed: _sendOtp,
                  ),
                ],

                if (_step == 2) ...[
                  if (_demoOtp.isNotEmpty) ...[
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                      margin: const EdgeInsets.only(bottom: 14),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF0FDF4),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(color: const Color(0xFFBBF7D0)),
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          const Icon(Icons.key_rounded, size: 16, color: Color(0xFF166534)),
                          const SizedBox(width: 8),
                          Text(
                            'OTP: $_demoOtp',
                            style: const TextStyle(
                              color: Color(0xFF166534),
                              fontWeight: FontWeight.w800,
                              fontSize: 15,
                              letterSpacing: 2,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                  AuthTextField(
                    controller: _otpController,
                    labelText: 'OTP Code',
                    hintText: '123456',
                    prefixIcon: Icons.pin_outlined,
                    onSubmitted: (_) => _verifyOtp(),
                  ),
                  const SizedBox(height: 20),
                  LoginSubmitButton(
                    label: isDe ? 'OTP bestätigen' : 'Verify OTP',
                    isLoading: _loading,
                    onPressed: _verifyOtp,
                  ),
                  const SizedBox(height: 10),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      TextButton(
                        onPressed: _loading ? null : () => setState(() { _error = null; _step = 1; }),
                        child: Text(isDe ? '← Zurück' : '← Back'),
                      ),
                      TextButton(
                        onPressed: _loading ? null : _sendOtp,
                        child: Text(isDe ? 'Code erneut senden' : 'Resend OTP'),
                      ),
                    ],
                  ),
                ],

                if (_step == 3) ...[
                  AuthTextField(
                    controller: _newPasswordController,
                    labelText: isDe ? 'Neues Passwort' : 'New Password',
                    hintText: '••••••••',
                    prefixIcon: Icons.lock_outline_rounded,
                    obscureText: _obscureNew,
                    suffixIcon: PasswordVisibilityToggle(
                      obscured: _obscureNew,
                      color: AppColors.textTertiary,
                      size: 20,
                      onPressed: () => setState(() => _obscureNew = !_obscureNew),
                    ),
                  ),
                  const SizedBox(height: 14),
                  AuthTextField(
                    controller: _confirmPasswordController,
                    labelText: isDe ? 'Passwort bestätigen' : 'Confirm Password',
                    hintText: '••••••••',
                    prefixIcon: Icons.lock_reset_rounded,
                    obscureText: _obscureConfirm,
                    onSubmitted: (_) => _resetPassword(),
                    suffixIcon: PasswordVisibilityToggle(
                      obscured: _obscureConfirm,
                      color: AppColors.textTertiary,
                      size: 20,
                      onPressed: () => setState(() => _obscureConfirm = !_obscureConfirm),
                    ),
                  ),
                  const SizedBox(height: 20),
                  LoginSubmitButton(
                    label: isDe ? 'Passwort ändern' : 'Change Password',
                    isLoading: _loading,
                    onPressed: _resetPassword,
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
