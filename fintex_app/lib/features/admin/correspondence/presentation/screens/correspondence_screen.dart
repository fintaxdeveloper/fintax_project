import 'package:flutter/material.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../services/api_service.dart';
import '../../../models/admin_dashboard_model.dart';

class CorrespondenceScreen extends StatefulWidget {
  final AdminClientItem client;
  final bool isDe;

  const CorrespondenceScreen({
    super.key,
    required this.client,
    required this.isDe,
  });

  @override
  State<CorrespondenceScreen> createState() => _CorrespondenceScreenState();
}

class _CorrespondenceScreenState extends State<CorrespondenceScreen> {
  List<Map<String, dynamic>> _items = [];
  bool _loading = true;
  String _statusFilter = 'open';
  final Map<String, TextEditingController> _replyCtrls = {};
  final Map<String, TextEditingController> _amountCtrls = {};

  @override
  void initState() {
    super.initState();
    _loadQueue();
  }

  @override
  void dispose() {
    for (final c in _replyCtrls.values) {
      c.dispose();
    }
    for (final c in _amountCtrls.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _loadQueue() async {
    setState(() => _loading = true);
    final cid = widget.client.clientNumber.isNotEmpty
        ? widget.client.clientNumber
        : widget.client.id;
    final list = await ApiService.getAdminCorrespondenceQueue(
      status: _statusFilter,
      clientId: cid,
    );
    if (!mounted) return;
    setState(() {
      _items = list ?? [];
      for (final item in _items) {
        final id = item['id']?.toString() ?? '';
        _replyCtrls.putIfAbsent(id, () => TextEditingController())
          ..text = item['reply_to_client']?.toString() ?? '';
        _amountCtrls.putIfAbsent(id, () => TextEditingController())
          ..text = item['amount_to_pay']?.toString() ?? '';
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
    final res = await ApiService.updateAdminCorrespondenceQueueItem(id, {
      'action': action,
      'reply_to_client': _replyCtrls[id]?.text.trim() ?? '',
      'amount_to_pay': _amountCtrls[id]?.text.trim() ?? '',
      if (queryMessage != null) 'query_message': queryMessage,
      'actor': 'M. Niazi',
    });
    if (!mounted) return;
    if (res['ok'] == true) {
      AppSnackbar.success(
        context,
        action == 'done'
            ? (widget.isDe ? 'Antwort gesendet' : 'Reply sent (Done)')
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
          isDe ? 'Korrespondenz — ${widget.client.name}' : 'Correspondence — ${widget.client.name}',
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
                          isDe ? 'Keine Briefe in dieser Ansicht.' : 'No letters in this view.',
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

          Text(
            isDe ? 'Antwort an den Mandanten *' : 'Reply to the client *',
            style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: AppColors.textSecondary),
          ),
          const SizedBox(height: 4),
          TextField(
            controller: _replyCtrls[id],
            maxLines: 3,
            style: const TextStyle(fontSize: 12.5),
            decoration: InputDecoration(
              hintText: isDe ? 'Erklärung / Empfehlung...' : 'Reply / instructions...',
              filled: true,
              fillColor: AppColors.background,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
            ),
          ),
          const SizedBox(height: 10),

          Text(
            isDe ? 'Betrag (optional)' : 'Amount for the client to pay (optional)',
            style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: AppColors.textSecondary),
          ),
          const SizedBox(height: 4),
          TextField(
            controller: _amountCtrls[id],
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            style: const TextStyle(fontSize: 12.5),
            decoration: InputDecoration(
              hintText: '0,00',
              isDense: true,
              filled: true,
              fillColor: AppColors.background,
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
            ),
          ),
          const SizedBox(height: 12),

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
