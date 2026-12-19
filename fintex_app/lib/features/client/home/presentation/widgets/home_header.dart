import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';

/// Top of the home tab: profile picture, welcome text with the user's name
/// and today's date, plus notification and refresh buttons.
/// Full-width soft teal→gold background (not a card) that runs behind the
/// status bar and ends in rounded bottom corners.
class HomeHeader extends StatelessWidget {
  final String welcomeText;
  final String displayName;
  final String? avatarUrl;
  final String? initials;
  final VoidCallback onRefresh;
  final VoidCallback? onNotificationTap;
  final VoidCallback? onProfileTap;

  const HomeHeader({
    super.key,
    required this.welcomeText,
    required this.displayName,
    this.avatarUrl,
    this.initials,
    required this.onRefresh,
    this.onNotificationTap,
    this.onProfileTap,
  });

  @override
  Widget build(BuildContext context) {
    final topInset = MediaQuery.of(context).padding.top;

    return Container(
      width: double.infinity,
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            Color(0xFFD9EDEC), // soft teal
            Color(0xFFEDF6F4),
            Color(0xFFFBF1DC), // warm cream gold
          ],
          stops: [0.0, 0.55, 1.0],
        ),
        borderRadius: const BorderRadius.vertical(bottom: Radius.circular(30)),
        boxShadow: [
          BoxShadow(
            color: AppColors.primary.withValues(alpha: 0.06),
            blurRadius: 18,
            offset: const Offset(0, 8),
          ),
        ],
      ),
      child: ClipRRect(
        borderRadius: const BorderRadius.vertical(bottom: Radius.circular(30)),
        child: Stack(
          children: [
            // Soft decorative shapes
            Positioned(
              top: -50,
              right: -40,
              child: _Blob(
                size: 170,
                color: AppColors.accentGold.withValues(alpha: 0.16),
              ),
            ),
            Positioned(
              bottom: -60,
              left: -30,
              child: _Blob(
                size: 140,
                color: AppColors.primary.withValues(alpha: 0.07),
              ),
            ),
            Positioned(
              top: topInset + 6,
              right: 120,
              child: _Blob(
                size: 26,
                color: Colors.white.withValues(alpha: 0.7),
              ),
            ),
            Padding(
              padding: EdgeInsets.fromLTRB(20, topInset + 16, 20, 22),
              child: _content(),
            ),
          ],
        ),
      ),
    );
  }

  Widget _content() {
    return Row(
      children: [
        GestureDetector(
          onTap: onProfileTap,
          child: _UserAvatar(
            displayName: displayName,
            avatarUrl: avatarUrl,
            initials: initials,
          ),
        ),
        const SizedBox(width: 14),
        Expanded(
          child: GestureDetector(
            onTap: onProfileTap,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '$welcomeText 👋',
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: AppColors.textSecondary,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w500,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  displayName,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 20,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -0.3,
                  ),
                ),
                const SizedBox(height: 4),
                Row(
                  children: [
                    const Icon(
                      Icons.calendar_today_rounded,
                      size: 12,
                      color: AppColors.primary,
                    ),
                    const SizedBox(width: 5),
                    Text(
                      _formattedDate(),
                      style: const TextStyle(
                        color: AppColors.primary,
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
        const SizedBox(width: 8),
        _HeaderIconButton(
          icon: Icons.notifications_none_rounded,
          showDot: true,
          onPressed: onNotificationTap ?? () {},
        ),
        const SizedBox(width: 8),
        _HeaderIconButton(icon: Icons.sync_rounded, onPressed: onRefresh),
      ],
    );
  }

  /// Today's date as DD.MM.YYYY.
  static String _formattedDate() {
    final now = DateTime.now();
    String two(int v) => v.toString().padLeft(2, '0');
    return '${two(now.day)}.${two(now.month)}.${now.year}';
  }
}

/// Round profile picture with a thin teal–gold gradient ring.
class _UserAvatar extends StatelessWidget {
  final String displayName;
  final String? avatarUrl;
  final String? initials;

  const _UserAvatar({
    required this.displayName,
    this.avatarUrl,
    this.initials,
  });

  @override
  Widget build(BuildContext context) {
    final fallback = _AvatarFallback(displayName: displayName, initials: initials);

    return Stack(
      clipBehavior: Clip.none,
      children: [
        Container(
          padding: const EdgeInsets.all(2),
          decoration: const BoxDecoration(
            shape: BoxShape.circle,
            gradient: LinearGradient(
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
              colors: [AppColors.primary, AppColors.accentGold],
            ),
          ),
          child: Container(
            padding: const EdgeInsets.all(2),
            decoration: const BoxDecoration(
              shape: BoxShape.circle,
              color: Colors.white,
            ),
            child: ClipOval(
              child: SizedBox(
                width: 50,
                height: 50,
                child: avatarUrl != null && avatarUrl!.isNotEmpty
                    ? Image.network(
                        avatarUrl!,
                        fit: BoxFit.cover,
                        loadingBuilder: (context, child, progress) =>
                            progress == null ? child : fallback,
                        errorBuilder: (context, error, stackTrace) => fallback,
                      )
                    : fallback,
              ),
            ),
          ),
        ),
        Positioned(
          right: 1,
          bottom: 1,
          child: Container(
            width: 13,
            height: 13,
            decoration: BoxDecoration(
              color: const Color(0xFF22C55E),
              shape: BoxShape.circle,
              border: Border.all(color: Colors.white, width: 2.5),
            ),
          ),
        ),
      ],
    );
  }
}

/// Initial letter on a light teal background, shown while the picture loads
/// or if it fails.
class _AvatarFallback extends StatelessWidget {
  final String displayName;
  final String? initials;

  const _AvatarFallback({required this.displayName, this.initials});

  @override
  Widget build(BuildContext context) {
    final text = (initials != null && initials!.isNotEmpty)
        ? initials!
        : (displayName.isNotEmpty ? displayName[0].toUpperCase() : 'M');

    return Container(
      color: AppColors.primaryLight,
      alignment: Alignment.center,
      child: Text(
        text,
        style: const TextStyle(
          color: AppColors.primary,
          fontSize: 18,
          fontWeight: FontWeight.w800,
        ),
      ),
    );
  }
}

/// White rounded icon button with a soft shadow and optional gold dot.
class _HeaderIconButton extends StatelessWidget {
  final IconData icon;
  final VoidCallback onPressed;
  final bool showDot;

  const _HeaderIconButton({
    required this.icon,
    required this.onPressed,
    this.showDot = false,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(14),
        boxShadow: const [
          BoxShadow(
            color: AppColors.shadowLight,
            blurRadius: 10,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Material(
        color: AppColors.surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: AppColors.borderLight),
        ),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: onPressed,
          child: SizedBox(
            width: 42,
            height: 42,
            child: Stack(
              alignment: Alignment.center,
              children: [
                Icon(icon, color: AppColors.textPrimary, size: 21),
                if (showDot)
                  Positioned(
                    top: 10,
                    right: 11,
                    child: Container(
                      width: 8,
                      height: 8,
                      decoration: BoxDecoration(
                        color: AppColors.accentGold,
                        shape: BoxShape.circle,
                        border: Border.all(
                          color: AppColors.surface,
                          width: 1.5,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Soft round shape used as background decoration.
class _Blob extends StatelessWidget {
  final double size;
  final Color color;

  const _Blob({required this.size, required this.color});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: color, shape: BoxShape.circle),
    );
  }
}
