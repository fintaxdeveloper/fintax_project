import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';

class ActionNeededEntry {
  final String title;
  final String subtitle;
  final Color dotColor;
  final VoidCallback onTap;

  const ActionNeededEntry({
    required this.title,
    required this.subtitle,
    required this.dotColor,
    required this.onTap,
  });
}

class ActionNeededCardWidget extends StatefulWidget {
  final int count;
  final VoidCallback onTap;
  final bool isDe;
  final List<ActionNeededEntry> items;

  const ActionNeededCardWidget({
    super.key,
    required this.count,
    required this.onTap,
    required this.isDe,
    this.items = const [],
  });

  @override
  State<ActionNeededCardWidget> createState() => _ActionNeededCardWidgetState();
}

class _ActionNeededCardWidgetState extends State<ActionNeededCardWidget> {
  bool _expanded = true;

  @override
  Widget build(BuildContext context) {
    if (widget.count <= 0) return const SizedBox.shrink();

    return Container(
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(20),
        border: Border.all(color: const Color(0xFF991B1B), width: 1.2),
        boxShadow: const [
          BoxShadow(color: Color(0x0A7F1D1D), blurRadius: 10, offset: Offset(0, 3)),
        ],
      ),
      clipBehavior: Clip.antiAlias,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          GestureDetector(
            onTap: () {
              if (widget.items.isNotEmpty) {
                setState(() => _expanded = !_expanded);
              } else {
                widget.onTap();
              }
            },
            child: Container(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
              decoration: const BoxDecoration(
                color: Color(0xFF7F1D1D),
              ),
              child: Row(
                children: [
                  const Icon(Icons.notifications_none_rounded, color: Colors.white, size: 22),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      widget.isDe ? 'Aktion erforderlich' : 'Action needed',
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 15.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  Container(
                    width: 24,
                    height: 24,
                    decoration: const BoxDecoration(
                      color: AppColors.error,
                      shape: BoxShape.circle,
                    ),
                    alignment: Alignment.center,
                    child: Text(
                      '${widget.count}',
                      style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w900),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Icon(
                    _expanded ? Icons.keyboard_arrow_up_rounded : Icons.keyboard_arrow_down_rounded,
                    color: Colors.white70,
                    size: 22,
                  ),
                ],
              ),
            ),
          ),
          if (_expanded && widget.items.isNotEmpty)
            for (int i = 0; i < widget.items.length; i++) ...[
              if (i > 0) const Divider(height: 1, color: AppColors.border),
              InkWell(
                onTap: widget.items[i].onTap,
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
                  child: Row(
                    children: [
                      Container(
                        width: 10,
                        height: 10,
                        decoration: BoxDecoration(
                          color: widget.items[i].dotColor,
                          shape: BoxShape.circle,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              widget.items[i].title,
                              style: const TextStyle(
                                color: AppColors.textPrimary,
                                fontSize: 14.5,
                                fontWeight: FontWeight.w800,
                                height: 1.25,
                              ),
                            ),
                            const SizedBox(height: 3),
                            Text(
                              widget.items[i].subtitle,
                              style: const TextStyle(
                                color: AppColors.textSecondary,
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ],
                        ),
                      ),
                      const Icon(Icons.keyboard_arrow_down_rounded, color: AppColors.textSecondary, size: 20),
                    ],
                  ),
                ),
              ),
            ],
        ],
      ),
    );
  }
}
