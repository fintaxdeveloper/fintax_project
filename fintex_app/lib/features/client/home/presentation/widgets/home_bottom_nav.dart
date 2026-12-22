import 'package:flutter/material.dart';
import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';

/// One tab of the bottom navigation.
class _NavTab {
  final IconData icon;
  final IconData selectedIcon;
  final String labelKey;

  const _NavTab(this.icon, this.selectedIcon, this.labelKey);
}

/// Floating bottom bar: four tabs with an animated highlight
/// (Home, Documents, Messages = chat with FinTax, Profile).
class CustomBottomNavBar extends StatelessWidget {
  final int currentIndex;
  final ValueChanged<int> onTap;

  /// Unread messages from FinTax (red badge on the Messages tab).
  final int messageUnread;

  /// Index of the Messages tab in [_tabs].
  static const messagesIndex = 2;

  const CustomBottomNavBar({
    super.key,
    required this.currentIndex,
    required this.onTap,
    this.messageUnread = 0,
  });

  // Order must match the pages in MainShell.
  static const _tabs = [
    _NavTab(Icons.home_outlined, Icons.home_rounded, 'home'),
    _NavTab(Icons.folder_outlined, Icons.folder_rounded, 'documents'),
    _NavTab(Icons.chat_bubble_outline_rounded, Icons.chat_bubble_rounded, 'navMessages'),
    _NavTab(Icons.person_outline_rounded, Icons.person_rounded, 'profile'),
  ];

  @override
  Widget build(BuildContext context) {
    final bottomInset = MediaQuery.of(context).padding.bottom;

    return ValueListenableBuilder<String>(
      valueListenable: Tr.languageNotifier,
      builder: (context, _, _) {
        Widget tab(int i) => Expanded(
              child: _NavItem(
                tab: _tabs[i],
                label: Tr.get(_tabs[i].labelKey),
                isSelected: currentIndex == i,
                badge: i == messagesIndex ? messageUnread : 0,
                onTap: () => onTap(i),
              ),
            );

        return Padding(
          padding: EdgeInsets.fromLTRB(16, 0, 16, bottomInset > 0 ? bottomInset : 14),
          child: Container(
            height: 70,
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(26),
              border: Border.all(color: AppColors.borderLight),
              boxShadow: [
                BoxShadow(
                  color: AppColors.primary.withValues(alpha: 0.12),
                  blurRadius: 30,
                  offset: const Offset(0, 10),
                ),
              ],
            ),
            padding: const EdgeInsets.symmetric(horizontal: 6),
            child: Row(
              children: [
                tab(0),
                tab(1),
                tab(2),
                tab(3),
              ],
            ),
          ),
        );
      },
    );
  }
}

typedef HomeBottomNav = CustomBottomNavBar;

class _NavItem extends StatelessWidget {
  final _NavTab tab;
  final String label;
  final bool isSelected;
  final VoidCallback onTap;
  final int badge;

  const _NavItem({
    required this.tab,
    required this.label,
    required this.isSelected,
    required this.onTap,
    this.badge = 0,
  });

  @override
  Widget build(BuildContext context) {
    final color = isSelected ? AppColors.primary : AppColors.textTertiary;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(18),
      child: Column(
        mainAxisAlignment: MainAxisAlignment.center,
        children: [
          AnimatedContainer(
            duration: const Duration(milliseconds: 250),
            curve: Curves.easeOutCubic,
            padding: EdgeInsets.symmetric(horizontal: isSelected ? 16 : 8, vertical: 5),
            decoration: BoxDecoration(
              color: isSelected ? AppColors.primaryLight : Colors.transparent,
              borderRadius: BorderRadius.circular(14),
            ),
            child: AnimatedSwitcher(
              duration: const Duration(milliseconds: 200),
              transitionBuilder: (child, anim) => ScaleTransition(scale: anim, child: child),
              child: Stack(
                key: ValueKey(isSelected),
                clipBehavior: Clip.none,
                children: [
                  Icon(
                    isSelected ? tab.selectedIcon : tab.icon,
                    color: color,
                    size: 23,
                  ),
                  if (badge > 0)
                    Positioned(
                      top: -5,
                      right: -9,
                      child: Container(
                        constraints: const BoxConstraints(minWidth: 17),
                        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
                        decoration: BoxDecoration(
                          color: const Color(0xFFDC2626),
                          borderRadius: BorderRadius.circular(9),
                          border: Border.all(color: AppColors.surface, width: 1.5),
                        ),
                        child: Text(
                          badge > 99 ? '99+' : '$badge',
                          textAlign: TextAlign.center,
                          style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.w800),
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 4),
          AnimatedDefaultTextStyle(
            duration: const Duration(milliseconds: 200),
            style: TextStyle(
              color: color,
              fontSize: 11,
              fontWeight: isSelected ? FontWeight.w800 : FontWeight.w500,
            ),
            child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis),
          ),
        ],
      ),
    );
  }
}
