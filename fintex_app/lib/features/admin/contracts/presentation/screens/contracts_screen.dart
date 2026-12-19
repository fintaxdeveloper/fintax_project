import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../services/api_service.dart';
import '../../../models/admin_dashboard_model.dart';

class ContractsScreen extends StatefulWidget {
  final AdminClientItem client;
  final bool isDe;

  const ContractsScreen({
    super.key,
    required this.client,
    required this.isDe,
  });

  @override
  State<ContractsScreen> createState() => _ContractsScreenState();
}

class _ContractsScreenState extends State<ContractsScreen> {
  List<Map<String, dynamic>> _items = [];
  bool _loading = true;
  String _statusFilter = 'open';
  final Map<String, String> _skr03Drafts = {};
  final Map<String, String> _dateDrafts = {};

  static const List<Map<String, String>> _skr03Options = [
    {'code': '', 'label': '–'},
    {'code': '4570', 'label': '4570 Vehicle leasing'},
    {'code': '4210', 'label': '4210 Rent'},
    {'code': '4360', 'label': '4360 Insurance'},
    {'code': '4920', 'label': '4920 Phone'},
    {'code': '4964', 'label': '4964 Software / IT'},
    {'code': '4980', 'label': '4980 Other operating expenses'},
  ];

  @override
  void initState() {
    super.initState();
    _loadQueue();
  }

  Future<void> _loadQueue() async {
    setState(() => _loading = true);
    final cid = widget.client.clientNumber.isNotEmpty
        ? widget.client.clientNumber
        : widget.client.id;
    final list = await ApiService.getAdminContractsQueue(
      status: _statusFilter,
      clientId: cid,
    );
    if (!mounted) return;
    setState(() {
      _items = list ?? [];
      for (final item in _items) {
        final id = item['id']?.toString() ?? '';
        _skr03Drafts[id] = item['skr03_account']?.toString() ?? '';
        _dateDrafts[id] = item['recurring_from']?.toString() ?? '';
      }
      _loading = false;
    });
  }

  Future<void> _runAction(
    Map<String, dynamic> item,
    String action, {
    String? queryMessage,
  }) async {
    final id = item['id']?.toString() ?? '';
    final res = await ApiService.updateAdminContractQueueItem(id, {
      'action': action,
      'skr03_account': _skr03Drafts[id] ?? '',
      'recurring_from': _dateDrafts[id] ?? '',
      if (queryMessage != null) 'query_message': queryMessage,
      'actor': 'M. Niazi',
    });
    if (!mounted) return;
    if (res['ok'] == true) {
      AppSnackbar.success(
        context,
        action == 'done'
            ? (widget.isDe ? 'Dauerbuchung eingerichtet' : 'Recurring booking set up')
            : (widget.isDe ? 'Aktualisiert' : 'Updated'),
      );
      _loadQueue();
    } else {
      AppSnackbar.error(context, res['error']?.toString() ?? AppSnackbar.tr('Action failed', 'Aktion fehlgeschlagen'));
    }
  }

  void _showAskClientDialog(Map<String, dynamic> item) {
    final ctrl = TextEditingController();
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(widget.isDe ? 'Mandant fragen' : 'Ask client'),
        content: TextField(
          controller: ctrl,
          maxLines: 3,
          decoration: InputDecoration(
            hintText: widget.isDe ? 'Nachricht eingeben...' : 'Enter query message...',
            border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: Text(widget.isDe ? 'Abbrechen' : 'Cancel')),
          ElevatedButton(
            onPressed: () {
              final msg = ctrl.text.trim();
              if (msg.isEmpty) return;
              Navigator.pop(ctx);
              _runAction(item, 'ask_client', queryMessage: msg);
            },
            child: Text(widget.isDe ? 'Senden' : 'Send'),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDe = widget.isDe;

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        title: Text(
          isDe ? 'Verträge — ${widget.client.name}' : 'Contracts — ${widget.client.name}',
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(color: AppColors.textPrimary, fontSize: 16, fontWeight: FontWeight.w900),
        ),
        iconTheme: const IconThemeData(color: AppColors.textPrimary),
        actions: [
          IconButton(onPressed: _loadQueue, icon: const Icon(Icons.refresh_rounded)),
        ],
      ),
      body: Column(
        children: [
          // Filter bar
          Container(
            color: AppColors.surface,
            padding: const EdgeInsets.fromLTRB(14, 8, 14, 10),
            child: Row(
              children: [
                _filterChip('open', isDe ? 'Offen' : 'Open'),
                _filterChip('in_progress', isDe ? 'In Arbeit' : 'In progress'),
                _filterChip('done', isDe ? 'Erledigt' : 'Done'),
                _filterChip('all', isDe ? 'Alle' : 'All'),
              ],
            ),
          ),
          const Divider(height: 1, color: AppColors.border),
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator())
                : _items.isEmpty
                    ? Center(
                        child: Text(
                          isDe ? 'Keine Verträge in dieser Ansicht.' : 'No contracts in this view.',
                          style: const TextStyle(color: AppColors.textSecondary, fontWeight: FontWeight.w600),
                        ),
                      )
                    : RefreshIndicator(
                        onRefresh: _loadQueue,
                        child: ListView.builder(
                          padding: const EdgeInsets.all(14),
                          itemCount: _items.length,
                          itemBuilder: (ctx, i) => _buildItemCard(_items[i], isDe),
                        ),
                      ),
          ),
        ],
      ),
    );
  }

  Widget _filterChip(String key, String label) {
    final active = _statusFilter == key;
    return Padding(
      padding: const EdgeInsets.only(right: 6),
      child: InkWell(
        onTap: () {
          setState(() => _statusFilter = key);
          _loadQueue();
        },
        borderRadius: BorderRadius.circular(18),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
          decoration: BoxDecoration(
            color: active ? AppColors.primary : AppColors.background,
            borderRadius: BorderRadius.circular(18),
            border: Border.all(color: active ? AppColors.primary : AppColors.border),
          ),
          child: Text(
            label,
            style: TextStyle(
              color: active ? Colors.white : AppColors.textPrimary,
              fontSize: 11.5,
              fontWeight: FontWeight.w800,
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildItemCard(Map<String, dynamic> item, bool isDe) {
    final id = item['id']?.toString() ?? '';
    final status = item['status']?.toString() ?? 'new';
    final title = item['title']?.toString() ?? '';
    final clientStatusText = item['client_app_status_text']?.toString() ?? '';
    final submittedData = (item['submitted_data'] as List<dynamic>? ?? [])
        .whereType<Map>()
        .toList();
    final docs = (item['documents'] as List<dynamic>? ?? [])
        .whereType<Map>()
        .toList();

    final currentSkr03 = _skr03Drafts[id] ?? '';
    final currentDate = _dateDrafts[id] ?? '';

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(15),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  title,
                  style: const TextStyle(color: AppColors.textPrimary, fontSize: 15, fontWeight: FontWeight.w900),
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: status == 'done'
                      ? AppColors.emeraldBox
                      : status == 'in_progress'
                          ? AppColors.purpleBox
                          : AppColors.blueBox,
                  borderRadius: BorderRadius.circular(7),
                ),
                child: Text(
                  status,
                  style: TextStyle(
                    color: status == 'done'
                        ? AppColors.emeraldIcon
                        : status == 'in_progress'
                            ? AppColors.purpleIcon
                            : AppColors.blueIcon,
                    fontSize: 11,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),

          // Submitted Data
          ...submittedData.map((r) => Padding(
                padding: const EdgeInsets.only(bottom: 4),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(r['label']?.toString() ?? '', style: const TextStyle(color: AppColors.textSecondary, fontSize: 12)),
                    Text(r['value']?.toString() ?? '', style: const TextStyle(color: AppColors.textPrimary, fontSize: 12.5, fontWeight: FontWeight.w800)),
                  ],
                ),
              )),

          if (docs.isNotEmpty) ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              children: docs
                  .map((d) => Chip(
                        avatar: const Icon(Icons.insert_drive_file_outlined, size: 14),
                        label: Text(d['filename']?.toString() ?? '', style: const TextStyle(fontSize: 11.5)),
                      ))
                  .toList(),
            ),
          ],

          const Divider(height: 18, color: AppColors.borderLight),

          // Process fields: Account (SKR03) * + Recurring booking from *
          Text('Account (SKR03) *', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: AppColors.textSecondary)),
          const SizedBox(height: 4),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10),
            decoration: BoxDecoration(
              color: AppColors.background,
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: AppColors.border),
            ),
            child: DropdownButtonHideUnderline(
              child: DropdownButton<String>(
                isExpanded: true,
                value: _skr03Options.any((o) => o['code'] == currentSkr03) ? currentSkr03 : '',
                items: _skr03Options
                    .map((o) => DropdownMenuItem(value: o['code'], child: Text(o['label']!, style: const TextStyle(fontSize: 12.5))))
                    .toList(),
                onChanged: (v) => setState(() => _skr03Drafts[id] = v ?? ''),
              ),
            ),
          ),
          const SizedBox(height: 10),

          Text(isDe ? 'Dauerbuchung ab *' : 'Recurring booking from *', style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: AppColors.textSecondary)),
          const SizedBox(height: 4),
          InkWell(
            onTap: () async {
              final picked = await showDatePicker(
                context: context,
                initialDate: DateTime.tryParse(currentDate) ?? DateTime.now(),
                firstDate: DateTime(2024),
                lastDate: DateTime(2030),
              );
              if (picked != null) {
                setState(() {
                  _dateDrafts[id] =
                      '${picked.year}-${picked.month.toString().padLeft(2, '0')}-${picked.day.toString().padLeft(2, '0')}';
                });
              }
            },
            child: Container(
              width: double.infinity,
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: AppColors.background,
                borderRadius: BorderRadius.circular(10),
                border: Border.all(color: AppColors.border),
              ),
              child: Text(
                currentDate.isNotEmpty ? currentDate : 'YYYY-MM-DD',
                style: TextStyle(
                  color: currentDate.isNotEmpty ? AppColors.textPrimary : AppColors.textTertiary,
                  fontSize: 12.5,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),

          // Action buttons
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              if (status == 'new')
                OutlinedButton(
                  onPressed: () => _runAction(item, 'start_working'),
                  child: Text(isDe ? 'Starten' : 'Start working'),
                ),
              if (status != 'done')
                ElevatedButton(
                  onPressed: () => _runAction(item, 'done'),
                  style: ElevatedButton.styleFrom(backgroundColor: const Color(0xFF10B981), foregroundColor: Colors.white),
                  child: Text(isDe ? 'Erledigt' : 'Done'),
                ),
              OutlinedButton(
                onPressed: () => _showAskClientDialog(item),
                child: Text(isDe ? 'Mandant fragen' : 'Ask client'),
              ),
            ],
          ),
          const SizedBox(height: 10),

          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: const Color(0xFFF5F3FF),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(color: const Color(0xFFDDD6FE)),
            ),
            child: Text(
              '${isDe ? "Mandanten-App:" : "Client sees:"} $clientStatusText',
              style: const TextStyle(color: Color(0xFF5B21B6), fontSize: 12, fontWeight: FontWeight.w700),
            ),
          ),
        ],
      ),
    );
  }
}
