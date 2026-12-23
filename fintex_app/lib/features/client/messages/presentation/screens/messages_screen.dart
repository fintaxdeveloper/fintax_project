import 'dart:math' as math;
import 'dart:async';

import 'package:flutter/material.dart';

import '../../../../../core/l10n/translations.dart';
import '../../../../../core/theme/app_colors.dart';
import '../../../../../core/widgets/app_snackbar.dart';
import '../../../../../services/api_service.dart';
import '../../../authentication/models/user_model.dart';

/// Chat between the client and FinTax ("Messages" tab of the bottom bar).
class MessagesScreen extends StatefulWidget {
  final UserModel user;

  /// true = shown as a tab of MainShell (no back button, room for the floating bottom bar).
  final bool embedded;

  /// false while another tab is shown: no polling, nothing is marked as read.
  final bool active;

  const MessagesScreen({super.key, required this.user, this.embedded = false, this.active = true});

  @override
  State<MessagesScreen> createState() => _MessagesScreenState();
}

class _MessagesScreenState extends State<MessagesScreen> {
  final _input = TextEditingController();
  final _scroll = ScrollController();
  List<Map<String, dynamic>> _messages = [];
  bool _loading = true;
  bool _sending = false;
  bool _loadFailed = false;
  Timer? _poll;

  bool get _isDe => Tr.currentLang == 'de';

  @override
  void initState() {
    super.initState();
    _load(first: true);
    // new answers from FinTax appear while the chat is open
    _poll = Timer.periodic(const Duration(seconds: 10), (_) {
      if (widget.active) _load();
    });
  }

  @override
  void didUpdateWidget(covariant MessagesScreen oldWidget) {
    super.didUpdateWidget(oldWidget);
    // tab opened again -> fetch new answers and mark them as read
    if (widget.active && !oldWidget.active) _load(first: true);
  }

  @override
  void dispose() {
    _poll?.cancel();
    _input.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<void> _load({bool first = false}) async {
    final list = await ApiService.fetchMessages(widget.user.id);
    if (!mounted) return;
    final grew = list != null && list.length != _messages.length;
    setState(() {
      if (list != null) _messages = list;
      _loadFailed = list == null && _messages.isEmpty;
      _loading = false;
    });
    if (list != null && (first || grew)) {
      if (widget.active) await ApiService.markMessagesRead(widget.user.id);
      _scrollToEnd();
    }
  }

  void _scrollToEnd() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (_scroll.hasClients) {
        _scroll.animateTo(
          _scroll.position.maxScrollExtent,
          duration: const Duration(milliseconds: 250),
          curve: Curves.easeOut,
        );
      }
    });
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    final msg = await ApiService.sendMessage(widget.user.id, text);
    if (!mounted) return;
    setState(() => _sending = false);
    if (msg == null) {
      AppSnackbar.error(context, _isDe ? 'Nachricht konnte nicht gesendet werden.' : 'Message could not be sent.');
      return;
    }
    _input.clear();
    setState(() => _messages = [..._messages, msg]);
    _scrollToEnd();
  }

  String _time(String? iso) {
    final d = DateTime.tryParse(iso ?? '')?.toLocal();
    if (d == null) return '';
    String two(int n) => n.toString().padLeft(2, '0');
    final now = DateTime.now();
    final sameDay = d.year == now.year && d.month == now.month && d.day == now.day;
    return sameDay ? '${two(d.hour)}:${two(d.minute)}' : '${two(d.day)}.${two(d.month)}. ${two(d.hour)}:${two(d.minute)}';
  }

  /// Space under the input field: phone buttons, or (as a tab) the floating bottom bar.
  double _inputBottomPadding(BuildContext context) {
    final mq = MediaQuery.of(context);
    final safe = mq.viewPadding.bottom;
    if (!widget.embedded) return 8.0 + safe;
    // Keyboard open: the bottom bar is hidden behind it and the main Scaffold already lifts the body.
    // Some phones also report the system button bar here, so only a real keyboard (> 120 dp) counts.
    final view = View.of(context);
    final keyboardDp = view.viewInsets.bottom / view.devicePixelRatio;
    if (keyboardDp > 120) return 8.0;
    // Floating bottom bar = 70 + its bottom gap (system buttons or 14). The main Scaffold (extendBody)
    // also passes the bar height as padding – take the larger one so the input never sits under the bar.
    final double bar = 70.0 + (safe > 0 ? safe : 14.0);
    return 8.0 + math.max(bar, mq.padding.bottom);
  }

  Widget _bubble(Map<String, dynamic> m) {
    final mine = m['sender'] == 'client';
    final read = mine && (m['read_at'] ?? '').toString().isNotEmpty;
    return Align(
      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
      child: Container(
        constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.78),
        margin: const EdgeInsets.symmetric(vertical: 4),
        padding: const EdgeInsets.fromLTRB(12, 9, 12, 7),
        decoration: BoxDecoration(
          color: mine ? AppColors.primary : AppColors.surface,
          borderRadius: BorderRadius.only(
            topLeft: const Radius.circular(16),
            topRight: const Radius.circular(16),
            bottomLeft: Radius.circular(mine ? 16 : 4),
            bottomRight: Radius.circular(mine ? 4 : 16),
          ),
          border: mine ? null : Border.all(color: AppColors.border),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (!mine)
              Padding(
                padding: const EdgeInsets.only(bottom: 2),
                child: Text(
                  (m['sender_name'] ?? 'FinTax').toString(),
                  style: const TextStyle(color: AppColors.primary, fontSize: 11.5, fontWeight: FontWeight.w800),
                ),
              ),
            Text(
              (m['text'] ?? '').toString(),
              style: TextStyle(color: mine ? Colors.white : AppColors.textPrimary, fontSize: 14.5, height: 1.3),
            ),
            const SizedBox(height: 3),
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  _time(m['created_at']?.toString()),
                  style: TextStyle(color: mine ? Colors.white70 : AppColors.textTertiary, fontSize: 10.5),
                ),
                if (mine) ...[
                  const SizedBox(width: 4),
                  Icon(read ? Icons.done_all_rounded : Icons.done_rounded, size: 14, color: read ? AppColors.accentGold : Colors.white70),
                ],
              ],
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: AppColors.background,
      resizeToAvoidBottomInset: !widget.embedded,
      appBar: AppBar(
        backgroundColor: AppColors.surface,
        elevation: 0,
        automaticallyImplyLeading: !widget.embedded,
        iconTheme: const IconThemeData(color: AppColors.textPrimary),
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('FinTax', style: TextStyle(color: AppColors.textPrimary, fontSize: 16, fontWeight: FontWeight.w800)),
            Text(
              _isDe ? 'Nachricht an Ihr Steuerbüro' : 'Message your tax office',
              style: const TextStyle(color: AppColors.textSecondary, fontSize: 12),
            ),
          ],
        ),
      ),
      body: Column(
        children: [
          Expanded(
            child: _loading
                ? const Center(child: CircularProgressIndicator(color: AppColors.primary))
                : _loadFailed
                    ? Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            Text(
                              _isDe ? 'Nachrichten konnten nicht geladen werden.' : 'Messages could not be loaded.',
                              style: const TextStyle(color: AppColors.textSecondary),
                            ),
                            TextButton(onPressed: () => _load(first: true), child: Text(_isDe ? 'Erneut' : 'Retry')),
                          ],
                        ),
                      )
                    : _messages.isEmpty
                        ? Center(
                            child: Padding(
                              padding: const EdgeInsets.all(32),
                              child: Column(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  const Icon(Icons.chat_bubble_outline_rounded, size: 48, color: AppColors.textTertiary),
                                  const SizedBox(height: 12),
                                  Text(
                                    _isDe
                                        ? 'Noch keine Nachrichten.\nSchreiben Sie FinTax Ihre Frage.'
                                        : 'No messages yet.\nWrite your question to FinTax.',
                                    textAlign: TextAlign.center,
                                    style: const TextStyle(color: AppColors.textSecondary, height: 1.4),
                                  ),
                                ],
                              ),
                            ),
                          )
                        : RefreshIndicator(
                            onRefresh: () => _load(first: true),
                            child: ListView.builder(
                              controller: _scroll,
                              padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
                              itemCount: _messages.length,
                              itemBuilder: (_, i) => _bubble(_messages[i]),
                            ),
                          ),
          ),
          // input bar (kept above the keyboard and the phone's navigation buttons)
          Container(
            color: AppColors.surface,
            padding: EdgeInsets.fromLTRB(12, 8, 8, _inputBottomPadding(context)),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(
                  child: TextField(
                    controller: _input,
                    minLines: 1,
                    maxLines: 5,
                    maxLength: 4000,
                    textCapitalization: TextCapitalization.sentences,
                    decoration: InputDecoration(
                      counterText: '',
                      hintText: _isDe ? 'Nachricht schreiben …' : 'Write a message …',
                      filled: true,
                      fillColor: AppColors.background,
                      contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                      border: OutlineInputBorder(borderRadius: BorderRadius.circular(22), borderSide: BorderSide.none),
                    ),
                  ),
                ),
                const SizedBox(width: 6),
                Material(
                  color: AppColors.primary,
                  shape: const CircleBorder(),
                  child: InkWell(
                    customBorder: const CircleBorder(),
                    onTap: _sending ? null : _send,
                    child: Padding(
                      padding: const EdgeInsets.all(11),
                      child: _sending
                          ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                          : const Icon(Icons.send_rounded, color: Colors.white, size: 20),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
