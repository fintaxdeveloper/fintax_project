import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';

class CompanyDetailsFilterBar extends StatelessWidget {
  final TextEditingController searchController;
  final String selectedStatus; // open, new, in_progress, query, done, all
  final bool isDe;
  final ValueChanged<String> onSearchChanged;
  final ValueChanged<String> onStatusChanged;

  const CompanyDetailsFilterBar({
    super.key,
    required this.searchController,
    required this.selectedStatus,
    required this.isDe,
    required this.onSearchChanged,
    required this.onStatusChanged,
  });

  @override
  Widget build(BuildContext context) {
    final statuses = <Map<String, String>>[
      {'key': 'open', 'label': isDe ? 'Offen' : 'Open'},
      {'key': 'new', 'label': isDe ? 'Neu' : 'New'},
      {'key': 'in_progress', 'label': isDe ? 'In Bearbeitung' : 'In progress'},
      {'key': 'query', 'label': isDe ? 'Rückfrage' : 'Query'},
      {'key': 'done', 'label': isDe ? 'Erledigt' : 'Done'},
      {'key': 'all', 'label': isDe ? 'Alle' : 'All'},
    ];

    return Container(
      padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
      decoration: const BoxDecoration(
        color: AppColors.surface,
        border: Border(bottom: BorderSide(color: AppColors.border)),
      ),
      child: Row(
        children: [
          // Search field
          Expanded(
            flex: 3,
            child: SizedBox(
              height: 40,
              child: TextField(
                controller: searchController,
                onChanged: onSearchChanged,
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
                decoration: InputDecoration(
                  hintText: isDe ? 'Mandant: Name oder Nr.' : 'Search client: name or no.',
                  hintStyle: const TextStyle(color: AppColors.textTertiary, fontSize: 12.5),
                  prefixIcon: const Icon(Icons.search_rounded, size: 18, color: AppColors.textTertiary),
                  isDense: true,
                  contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 8),
                  filled: true,
                  fillColor: AppColors.background,
                  border: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: const BorderSide(color: AppColors.border),
                  ),
                  enabledBorder: OutlineInputBorder(
                    borderRadius: BorderRadius.circular(12),
                    borderSide: const BorderSide(color: AppColors.border),
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(width: 10),
          // Status Dropdown
          Expanded(
            flex: 2,
            child: Container(
              height: 40,
              padding: const EdgeInsets.symmetric(horizontal: 10),
              decoration: BoxDecoration(
                color: AppColors.background,
                borderRadius: BorderRadius.circular(12),
                border: Border.all(color: AppColors.border),
              ),
              child: DropdownButtonHideUnderline(
                child: DropdownButton<String>(
                  value: selectedStatus,
                  isExpanded: true,
                  icon: const Icon(Icons.keyboard_arrow_down_rounded, size: 18),
                  style: const TextStyle(
                    color: AppColors.textPrimary,
                    fontSize: 12.5,
                    fontWeight: FontWeight.w700,
                  ),
                  items: statuses
                      .map(
                        (s) => DropdownMenuItem<String>(
                          value: s['key'],
                          child: Text(s['label']!, overflow: TextOverflow.ellipsis),
                        ),
                      )
                      .toList(),
                  onChanged: (v) {
                    if (v != null) onStatusChanged(v);
                  },
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
