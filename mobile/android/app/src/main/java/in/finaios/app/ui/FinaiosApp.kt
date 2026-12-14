package `in`.finaios.app.ui

import android.content.Context
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import `in`.finaios.app.BuildConfig
import `in`.finaios.app.data.*
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.text.NumberFormat
import java.util.Locale

data class ApkUpdateUiState(
    val status: String = "idle",
    val progress: Int = 0,
    val message: String = ""
)

data class ChatMsg(val role: String, val text: String)

private fun fmtInr(v: Double): String {
    val nf = NumberFormat.getCurrencyInstance(Locale("en", "IN"))
    nf.maximumFractionDigits = 0
    return nf.format(v)
}

@Composable
fun FinaiosApp(
    context: Context,
    isLoggedIn: Boolean,
    apkUpdateState: ApkUpdateUiState,
    onLoginSuccess: (UserProfile) -> Unit,
    onLogout: () -> Unit,
    onStartGoogleLogin: () -> Unit,
    onStartInAppApkUpdate: (String) -> Unit,
    onStartVoiceInput: ((String) -> Unit) -> Unit,
    onSpeakText: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var startupUpdate by remember { mutableStateOf<UpdateInfo?>(null) }
    var dismissUpdateModal by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        val res = withContext(Dispatchers.IO) { FinaiosApi.checkUpdates(context, force = true) }
        if (res.ok && res.data?.updateAvailable == true) {
            startupUpdate = res.data
        }
    }

    Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        if (!isLoggedIn) {
            LoginScreen(
                context = context,
                onLoginSuccess = onLoginSuccess,
                onStartGoogleLogin = onStartGoogleLogin
            )
        } else {
            MainShell(
                context = context,
                apkUpdateState = apkUpdateState,
                onLogout = onLogout,
                onStartInAppApkUpdate = onStartInAppApkUpdate,
                onStartVoiceInput = onStartVoiceInput,
                onSpeakText = onSpeakText
            )
        }

        val pendingUpd = startupUpdate
        if (pendingUpd != null && !dismissUpdateModal) {
            AlertDialog(
                onDismissRequest = { if (apkUpdateState.status != "downloading") dismissUpdateModal = true },
                title = { Text("FinAIOS v${pendingUpd.latestVersion} Available", fontWeight = FontWeight.Bold) },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text(
                            "Installed: v${pendingUpd.currentVersion}  •  Latest: v${pendingUpd.latestVersion}",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        if (apkUpdateState.status == "downloading" || apkUpdateState.status == "installing" || apkUpdateState.status == "permission_required" || apkUpdateState.status == "failed") {
                            LinearProgressIndicator(
                                progress = { (apkUpdateState.progress.coerceIn(0, 100)) / 100f },
                                modifier = Modifier.fillMaxWidth()
                            )
                            Text(apkUpdateState.message, style = MaterialTheme.typography.bodySmall)
                        } else if (pendingUpd.releaseNotes.isNotBlank()) {
                            Text(pendingUpd.releaseNotes.take(260), style = MaterialTheme.typography.bodySmall)
                        }
                    }
                },
                confirmButton = {
                    Button(
                        enabled = apkUpdateState.status != "downloading",
                        onClick = { onStartInAppApkUpdate(pendingUpd.downloadUrl) }
                    ) {
                        Text(if (apkUpdateState.status == "downloading") "Downloading ${apkUpdateState.progress}%" else "Update In-App")
                    }
                },
                dismissButton = {
                    TextButton(
                        enabled = apkUpdateState.status != "downloading",
                        onClick = { dismissUpdateModal = true }
                    ) { Text("Later") }
                }
            )
        }
    }
}

@Composable
private fun LoginScreen(
    context: Context,
    onLoginSuccess: (UserProfile) -> Unit,
    onStartGoogleLogin: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var isSignup by remember { mutableStateOf(false) }
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Text("FinAIOS", fontSize = 32.sp, fontWeight = FontWeight.ExtraBold, color = IndigoPrimary)
        Text(
            if (isSignup) "Create your native FinAIOS account" else "Sign in to your native FinAIOS workspace",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Spacer(Modifier.height(24.dp))

        if (isSignup) {
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                label = { Text("Full Name") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Spacer(Modifier.height(12.dp))
        }
        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            label = { Text("Email") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("Password") },
            singleLine = true,
            visualTransformation = PasswordVisualTransformation(),
            modifier = Modifier.fillMaxWidth()
        )

        if (!errorMsg.isNullOrBlank()) {
            Spacer(Modifier.height(10.dp))
            Text(errorMsg!!, color = RoseExpense, style = MaterialTheme.typography.bodySmall)
        }

        Spacer(Modifier.height(18.dp))
        Button(
            modifier = Modifier.fillMaxWidth().height(50.dp),
            enabled = !loading && email.isNotBlank() && password.isNotBlank(),
            onClick = {
                loading = true
                errorMsg = null
                scope.launch {
                    val res = withContext(Dispatchers.IO) {
                        if (isSignup) FinaiosApi.register(context, name, email, password)
                        else FinaiosApi.login(context, email, password)
                    }
                    loading = false
                    if (res.ok && res.data != null) onLoginSuccess(res.data)
                    else errorMsg = res.error ?: "Authentication failed"
                }
            }
        ) {
            if (loading) CircularProgressIndicator(modifier = Modifier.size(20.dp), color = Color.White, strokeWidth = 2.dp)
            else Text(if (isSignup) "Create Account" else "Sign In")
        }

        Spacer(Modifier.height(10.dp))
        OutlinedButton(
            modifier = Modifier.fillMaxWidth().height(48.dp),
            onClick = onStartGoogleLogin
        ) {
            Text("Continue with Google")
        }

        Spacer(Modifier.height(12.dp))
        TextButton(onClick = { isSignup = !isSignup; errorMsg = null }) {
            Text(if (isSignup) "Already have an account? Sign In" else "New to FinAIOS? Create Account")
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MainShell(
    context: Context,
    apkUpdateState: ApkUpdateUiState,
    onLogout: () -> Unit,
    onStartInAppApkUpdate: (String) -> Unit,
    onStartVoiceInput: ((String) -> Unit) -> Unit,
    onSpeakText: (String) -> Unit
) {
    var tab by remember { mutableIntStateOf(0) }
    val tabs = listOf("Home", "Ledger", "Udhaar", "Copilot", "Settings")

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("FinAIOS", fontWeight = FontWeight.Bold) },
                actions = {
                    Text(
                        "v${FinaiosStore.getAppVersion(context)}",
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(end = 16.dp)
                    )
                }
            )
        },
        bottomBar = {
            NavigationBar {
                NavigationBarItem(selected = tab == 0, onClick = { tab = 0 }, icon = { Icon(Icons.Default.Home, null) }, label = { Text(tabs[0]) })
                NavigationBarItem(selected = tab == 1, onClick = { tab = 1 }, icon = { Icon(Icons.Default.ReceiptLong, null) }, label = { Text(tabs[1]) })
                NavigationBarItem(selected = tab == 2, onClick = { tab = 2 }, icon = { Icon(Icons.Default.AccountBalanceWallet, null) }, label = { Text(tabs[2]) })
                NavigationBarItem(selected = tab == 3, onClick = { tab = 3 }, icon = { Icon(Icons.Default.AutoAwesome, null) }, label = { Text(tabs[3]) })
                NavigationBarItem(selected = tab == 4, onClick = { tab = 4 }, icon = { Icon(Icons.Default.Settings, null) }, label = { Text(tabs[4]) })
            }
        }
    ) { pad ->
        Box(modifier = Modifier.fillMaxSize().padding(pad)) {
            when (tab) {
                0 -> DashboardTab(context)
                1 -> TransactionsTab(context)
                2 -> UdhaarTab(context)
                3 -> CopilotTab(context, onStartVoiceInput, onSpeakText)
                4 -> SettingsTab(context, apkUpdateState, onLogout, onStartInAppApkUpdate)
            }
        }
    }
}

@Composable
private fun DashboardTab(context: Context) {
    val scope = rememberCoroutineScope()
    var summary by remember { mutableStateOf(DashboardSummary()) }
    var recent by remember { mutableStateOf<List<TransactionItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }

    fun reload() {
        loading = true
        scope.launch {
            val s = withContext(Dispatchers.IO) { FinaiosApi.getDashboardSummary(context) }
            val t = withContext(Dispatchers.IO) { FinaiosApi.getTransactions(context) }
            if (s.ok && s.data != null) summary = s.data
            if (t.ok && t.data != null) recent = t.data.take(10)
            loading = false
        }
    }

    LaunchedEffect(Unit) { reload() }

    LazyColumn(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Text("Overview", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                IconButton(onClick = { reload() }) { Icon(Icons.Default.Refresh, "Refresh") }
            }
        }
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                StatTile("Income", fmtInr(summary.totalIncome), EmeraldIncome, Modifier.weight(1f))
                StatTile("Expense", fmtInr(summary.totalExpense), RoseExpense, Modifier.weight(1f))
            }
        }
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                StatTile("Net Balance", fmtInr(summary.netProfit), IndigoPrimary, Modifier.weight(1f))
                StatTile("Udhaar Due", fmtInr(summary.pendingReceivable), AmberUdhaar, Modifier.weight(1f))
            }
        }
        item {
            Text("Recent Transactions", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
        }
        if (loading) {
            item { CircularProgressIndicator() }
        } else if (recent.isEmpty()) {
            item { Text("No transactions yet.", color = MaterialTheme.colorScheme.onSurfaceVariant) }
        } else {
            items(recent) { tx -> TransactionRow(tx, onDelete = null) }
        }
    }
}

@Composable
private fun StatTile(title: String, value: String, accent: Color, modifier: Modifier = Modifier) {
    Card(modifier = modifier, shape = RoundedCornerShape(16.dp)) {
        Column(modifier = Modifier.padding(14.dp)) {
            Text(title, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(4.dp))
            Text(value, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold, color = accent, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun TransactionRow(tx: TransactionItem, onDelete: (() -> Unit)?) {
    val isInc = tx.type.lowercase() == "income"
    Card(shape = RoundedCornerShape(14.dp)) {
        Row(
            modifier = Modifier.fillMaxWidth().padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween
        ) {
            Column(modifier = Modifier.weight(1f)) {
                Text(tx.description, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text("${tx.category}  •  ${tx.date}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    (if (isInc) "+" else "-") + fmtInr(tx.amount),
                    fontWeight = FontWeight.Bold,
                    color = if (isInc) EmeraldIncome else RoseExpense
                )
                if (onDelete != null) {
                    IconButton(onClick = onDelete) {
                        Icon(Icons.Default.Delete, contentDescription = "Delete", tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
}

@Composable
private fun TransactionsTab(context: Context) {
    val scope = rememberCoroutineScope()
    var filter by remember { mutableStateOf("all") }
    var items by remember { mutableStateOf<List<TransactionItem>>(emptyList()) }
    var showAdd by remember { mutableStateOf(false) }

    fun reload() {
        scope.launch {
            val res = withContext(Dispatchers.IO) { FinaiosApi.getTransactions(context, filter) }
            if (res.ok && res.data != null) items = res.data
        }
    }

    LaunchedEffect(filter) { reload() }

    Box(modifier = Modifier.fillMaxSize()) {
        Column(modifier = Modifier.fillMaxSize().padding(16.dp)) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("all" to "All", "income" to "Income", "expense" to "Expense").forEach { (k, label) ->
                    FilterChip(selected = filter == k, onClick = { filter = k }, label = { Text(label) })
                }
            }
            Spacer(Modifier.height(10.dp))
            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                items(items) { tx ->
                    TransactionRow(tx) {
                        scope.launch {
                            withContext(Dispatchers.IO) { FinaiosApi.deleteTransaction(context, tx.id) }
                            reload()
                        }
                    }
                }
            }
        }
        FloatingActionButton(
            onClick = { showAdd = true },
            modifier = Modifier.align(Alignment.BottomEnd).padding(20.dp),
            containerColor = IndigoPrimary
        ) { Icon(Icons.Default.Add, "Add", tint = Color.White) }
    }

    if (showAdd) {
        var type by remember { mutableStateOf("expense") }
        var amount by remember { mutableStateOf("") }
        var desc by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showAdd = false },
            title = { Text("Add Transaction") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = type == "expense", onClick = { type = "expense" }, label = { Text("Expense") })
                        FilterChip(selected = type == "income", onClick = { type = "income" }, label = { Text("Income") })
                    }
                    OutlinedTextField(value = amount, onValueChange = { amount = it }, label = { Text("Amount (INR)") }, singleLine = true)
                    OutlinedTextField(value = desc, onValueChange = { desc = it }, label = { Text("Description") }, singleLine = true)
                }
            },
            confirmButton = {
                Button(onClick = {
                    val amt = amount.toDoubleOrNull() ?: return@Button
                    showAdd = false
                    scope.launch {
                        withContext(Dispatchers.IO) { FinaiosApi.createTransaction(context, type, amt, desc) }
                        reload()
                    }
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { showAdd = false }) { Text("Cancel") } }
        )
    }
}

@Composable
private fun UdhaarTab(context: Context) {
    val scope = rememberCoroutineScope()
    var list by remember { mutableStateOf<List<UdhaarItem>>(emptyList()) }
    var showAdd by remember { mutableStateOf(false) }

    fun reload() {
        scope.launch {
            val res = withContext(Dispatchers.IO) { FinaiosApi.listUdhaar(context) }
            if (res.ok && res.data != null) list = res.data
        }
    }
    LaunchedEffect(Unit) { reload() }

    Box(modifier = Modifier.fillMaxSize()) {
        LazyColumn(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            item { Text("Udhaar Khata", style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold) }
            if (list.isEmpty()) {
                item { Text("No Udhaar records yet.", color = MaterialTheme.colorScheme.onSurfaceVariant) }
            } else {
                items(list) { u ->
                    Card(shape = RoundedCornerShape(14.dp)) {
                        Row(modifier = Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Column(modifier = Modifier.weight(1f)) {
                                Text(u.partyName, fontWeight = FontWeight.Bold)
                                Text("${if (u.direction == "given") "To Receive" else "To Pay"} • ${u.createdAt}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                if (u.phone.isNotBlank()) Text(u.phone, style = MaterialTheme.typography.bodySmall)
                            }
                            Text(
                                fmtInr(u.remaining),
                                fontWeight = FontWeight.Bold,
                                color = if (u.direction == "given") EmeraldIncome else RoseExpense
                            )
                        }
                    }
                }
            }
        }
        FloatingActionButton(
            onClick = { showAdd = true },
            modifier = Modifier.align(Alignment.BottomEnd).padding(20.dp),
            containerColor = IndigoPrimary
        ) { Icon(Icons.Default.Add, "Add Udhaar", tint = Color.White) }
    }

    if (showAdd) {
        var party by remember { mutableStateOf("") }
        var amount by remember { mutableStateOf("") }
        var phone by remember { mutableStateOf("") }
        var notes by remember { mutableStateOf("") }
        var direction by remember { mutableStateOf("given") }
        AlertDialog(
            onDismissRequest = { showAdd = false },
            title = { Text("New Udhaar Entry") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(selected = direction == "given", onClick = { direction = "given" }, label = { Text("Given (Lena)") })
                        FilterChip(selected = direction == "taken", onClick = { direction = "taken" }, label = { Text("Taken (Dena)") })
                    }
                    OutlinedTextField(value = party, onValueChange = { party = it }, label = { Text("Customer / Party Name") }, singleLine = true)
                    OutlinedTextField(value = amount, onValueChange = { amount = it }, label = { Text("Amount (INR)") }, singleLine = true)
                    OutlinedTextField(value = phone, onValueChange = { phone = it }, label = { Text("Phone (Optional)") }, singleLine = true)
                    OutlinedTextField(value = notes, onValueChange = { notes = it }, label = { Text("Notes (Optional)") }, singleLine = true)
                }
            },
            confirmButton = {
                Button(onClick = {
                    val amt = amount.toDoubleOrNull() ?: return@Button
                    if (party.isBlank()) return@Button
                    showAdd = false
                    scope.launch {
                        withContext(Dispatchers.IO) { FinaiosApi.createUdhaar(context, party, amt, direction, phone, notes) }
                        reload()
                    }
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { showAdd = false }) { Text("Cancel") } }
        )
    }
}

@Composable
private fun CopilotTab(
    context: Context,
    onStartVoiceInput: ((String) -> Unit) -> Unit,
    onSpeakText: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    var input by remember { mutableStateOf("") }
    var convId by remember { mutableStateOf<String?>(null) }
    var sending by remember { mutableStateOf(false) }
    val messages = remember { mutableStateListOf<ChatMsg>() }

    fun sendText(text: String) {
        val clean = text.trim()
        if (clean.isBlank() || sending) return
        messages.add(ChatMsg("user", clean))
        input = ""
        sending = true
        scope.launch {
            val res = withContext(Dispatchers.IO) { FinaiosApi.chatCopilot(context, clean, convId) }
            sending = false
            if (res.ok && res.data != null) {
                convId = res.data.second ?: convId
                messages.add(ChatMsg("assistant", res.data.first))
                onSpeakText(res.data.first)
            } else {
                messages.add(ChatMsg("assistant", "Error: ${res.error ?: "Unable to reach AI Copilot"}"))
            }
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(14.dp)) {
        LazyColumn(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            if (messages.isEmpty()) {
                item {
                    Text(
                        "Ask FinAIOS Copilot to record expenses, Udhaar, or check balances.",
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            } else {
                items(messages) { m ->
                    val isUser = m.role == "user"
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = if (isUser) Arrangement.End else Arrangement.Start) {
                        Box(
                            modifier = Modifier
                                .background(
                                    if (isUser) IndigoPrimary else MaterialTheme.colorScheme.surfaceVariant,
                                    RoundedCornerShape(14.dp)
                                )
                                .padding(12.dp)
                                .widthIn(max = 280.dp)
                        ) {
                            Text(m.text, color = if (isUser) Color.White else MaterialTheme.colorScheme.onSurface)
                        }
                    }
                }
            }
        }
        Spacer(Modifier.height(8.dp))
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            IconButton(onClick = { onStartVoiceInput { spoken -> sendText(spoken) } }) {
                Icon(Icons.Default.Mic, "Voice", tint = IndigoPrimary)
            }
            OutlinedTextField(
                value = input,
                onValueChange = { input = it },
                placeholder = { Text("Message Copilot...") },
                singleLine = true,
                modifier = Modifier.weight(1f)
            )
            IconButton(enabled = !sending && input.isNotBlank(), onClick = { sendText(input) }) {
                Icon(Icons.Default.Send, "Send", tint = IndigoPrimary)
            }
        }
    }
}

@Composable
private fun SettingsTab(
    context: Context,
    apkUpdateState: ApkUpdateUiState,
    onLogout: () -> Unit,
    onStartInAppApkUpdate: (String) -> Unit
) {
    val scope = rememberCoroutineScope()
    val user = remember { FinaiosStore.loadCachedUser(context) }
    var lockOnScreen by remember { mutableStateOf(FinaiosStore.isLockOnScreenOff(context)) }
    var updateInfo by remember { mutableStateOf<UpdateInfo?>(null) }
    var checking by remember { mutableStateOf(false) }
    val sig = remember { FinaiosStore.getAppSignatureSha256(context) }
    val sigValid = sig.isNotBlank() && sig.equals(BuildConfig.EXPECTED_CERT_SHA256, ignoreCase = true)

    LazyColumn(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        item {
            Card(shape = RoundedCornerShape(16.dp)) {
                Column(modifier = Modifier.fillMaxWidth().padding(16.dp)) {
                    Text(user?.name ?: "FinAIOS User", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    Text(user?.email ?: "", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(6.dp))
                    Text(
                        if (sigValid) "APK Signature Verified (Release)" else "APK Signature: ${sig.take(16)}...",
                        style = MaterialTheme.typography.bodySmall,
                        color = if (sigValid) EmeraldIncome else AmberUdhaar
                    )
                }
            }
        }
        item {
            Card(shape = RoundedCornerShape(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(16.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text("Lock Screen Auto-Logout", fontWeight = FontWeight.SemiBold)
                        Text("Immediately sign out when screen locks", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Switch(checked = lockOnScreen, onCheckedChange = {
                        lockOnScreen = it
                        FinaiosStore.setLockOnScreenOff(context, it)
                    })
                }
            }
        }
        item {
            Card(shape = RoundedCornerShape(16.dp)) {
                Column(modifier = Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("App Updates (v${FinaiosStore.getAppVersion(context)})", fontWeight = FontWeight.Bold)
                    if (apkUpdateState.status == "downloading" || apkUpdateState.status == "installing" || apkUpdateState.status == "failed") {
                        LinearProgressIndicator(progress = { apkUpdateState.progress / 100f }, modifier = Modifier.fillMaxWidth())
                        Text(apkUpdateState.message, style = MaterialTheme.typography.bodySmall)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(enabled = !checking, onClick = {
                            checking = true
                            scope.launch {
                                val res = withContext(Dispatchers.IO) { FinaiosApi.checkUpdates(context, force = true) }
                                checking = false
                                if (res.ok) updateInfo = res.data
                            }
                        }) { Text(if (checking) "Checking..." else "Check Updates") }

                        val u = updateInfo
                        if (u != null && u.updateAvailable) {
                            Button(onClick = { onStartInAppApkUpdate(u.downloadUrl) }) {
                                Text("Install v${u.latestVersion}")
                            }
                        }
                    }
                    if (updateInfo != null && updateInfo?.updateAvailable == false) {
                        Text("You are on the latest version (v${updateInfo?.currentVersion}).", style = MaterialTheme.typography.bodySmall, color = EmeraldIncome)
                    }
                }
            }
        }
        item {
            Button(
                onClick = onLogout,
                colors = ButtonDefaults.buttonColors(containerColor = RoseExpense),
                modifier = Modifier.fillMaxWidth().height(48.dp)
            ) {
                Text("Log Out", color = Color.White, fontWeight = FontWeight.Bold)
            }
        }
    }
}
