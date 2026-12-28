import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

// Java 17+，在本文件所在目录执行 java RefundApplicationDemo.java
// 用嵌套类型展示各层。HTTP 和数据库均为内存模拟，时钟由测试指定。
public class RefundApplicationDemo {
    // entity：只查询已签收的订单，故 OrderPO 无需再包含订单状态。
    record OrderPO(String orderId, String readerId, Instant signedAt) {}
    record RefundRequestPO(String requestId, String orderId, Instant createdAt, String status) {}

    // dao.api
    interface OrderDao {
        Optional<OrderPO> findSigned(String readerId, String orderId);
    }
    interface RefundDao {
        SaveResult createOnce(String orderId, Instant now);
    }
    record SaveResult(boolean created, RefundRequestPO request) {}

    // service.api：仅新建和重复提交时返回申请编号。
    enum ApplyCode { CREATED, ALREADY_APPLIED, ORDER_UNAVAILABLE, REFUND_EXPIRED }
    record ApplyResultVO(ApplyCode code, String requestId) {}
    interface RefundService {
        ApplyResultVO apply(String readerId, String orderId, Instant now);
    }

    // service.impl
    static final class RefundPolicy {
        private final Duration window;

        RefundPolicy(int days) {
            window = Duration.ofDays(days);
        }

        public boolean allows(Instant signedAt, Instant now) {
            return !now.isBefore(signedAt) && !now.isAfter(signedAt.plus(window));
        }
    }

    static final class RefundServiceImpl implements RefundService {
        private final OrderDao orderDao;
        private final RefundDao refundDao;
        private final RefundPolicy policy;

        RefundServiceImpl(OrderDao orderDao, RefundDao refundDao, RefundPolicy policy) {
            this.orderDao = orderDao;
            this.refundDao = refundDao;
            this.policy = policy;
        }

        @Override
        public ApplyResultVO apply(String readerId, String orderId, Instant now) {
            Optional<OrderPO> order = orderDao.findSigned(readerId, orderId);
            if (order.isEmpty()) {
                return new ApplyResultVO(ApplyCode.ORDER_UNAVAILABLE, null);
            }
            if (!policy.allows(order.get().signedAt(), now)) {
                return new ApplyResultVO(ApplyCode.REFUND_EXPIRED, null);
            }
            SaveResult saved = refundDao.createOnce(orderId, now);
            ApplyCode code = saved.created() ? ApplyCode.CREATED : ApplyCode.ALREADY_APPLIED;
            return new ApplyResultVO(code, saved.request().requestId());
        }
    }

    // controller：readerId 来自已验证的会话，客户端只提交订单号。
    record HttpResponse(int status, String body) {}
    static final class RefundController {
        private final RefundService service;
        private final String readerId;
        private final Clock clock;

        RefundController(RefundService service, String readerId, Clock clock) {
            this.service = service;
            this.readerId = readerId;
            this.clock = clock;
        }

        public HttpResponse submit(String orderId) {
            ApplyResultVO result = service.apply(readerId, orderId, clock.instant());
            return switch (result.code()) {
                case CREATED -> new HttpResponse(201,
                    "{\"requestId\":\"%s\",\"status\":\"PENDING_REVIEW\"}".formatted(result.requestId()));
                case ALREADY_APPLIED -> new HttpResponse(409,
                    "{\"code\":\"ALREADY_APPLIED\",\"requestId\":\"%s\"}".formatted(result.requestId()));
                case ORDER_UNAVAILABLE -> new HttpResponse(404, "{\"code\":\"ORDER_UNAVAILABLE\"}");
                case REFUND_EXPIRED -> new HttpResponse(422, "{\"code\":\"REFUND_EXPIRED\"}");
            };
        }
    }

    // dao.impl
    static final class OrderDaoImpl implements OrderDao {
        private final List<OrderPO> signedOrders;

        OrderDaoImpl(List<OrderPO> signedOrders) {
            this.signedOrders = List.copyOf(signedOrders);
        }

        @Override
        public Optional<OrderPO> findSigned(String readerId, String orderId) {
            return signedOrders.stream()
                .filter(o -> o.readerId().equals(readerId) && o.orderId().equals(orderId))
                .findFirst();
        }
    }

    static final class RefundDaoImpl implements RefundDao {
        private final ConcurrentHashMap<String, RefundRequestPO> rows = new ConcurrentHashMap<>();
        private final AtomicInteger nextId = new AtomicInteger(2031);

        @Override
        public SaveResult createOnce(String orderId, Instant now) {
            // 按订单号原子创建，模拟 UNIQUE(order_id)。只有首次写入才执行回调。
            AtomicBoolean created = new AtomicBoolean(false);
            RefundRequestPO request = rows.computeIfAbsent(orderId, id -> {
                created.set(true);
                return new RefundRequestPO("R-" + nextId.getAndIncrement(), id, now, "PENDING_REVIEW");
            });
            return new SaveResult(created.get(), request);
        }
    }

    // 七个场景。每个场景有独立的申请表，同一场景的两端共用同一个服务。
    static final String READER = "U-17"; // 小林
    static final String ORDER = "O-1042";
    static final Instant SIGNED = Instant.parse("2026-12-01T10:00:00+08:00");
    static final HttpResponse CREATED = new HttpResponse(201,
        "{\"requestId\":\"R-2031\",\"status\":\"PENDING_REVIEW\"}");
    static final HttpResponse DUPLICATE = new HttpResponse(409,
        "{\"code\":\"ALREADY_APPLIED\",\"requestId\":\"R-2031\"}");
    static final HttpResponse UNAVAILABLE = new HttpResponse(404, "{\"code\":\"ORDER_UNAVAILABLE\"}");
    static final HttpResponse EXPIRED = new HttpResponse(422, "{\"code\":\"REFUND_EXPIRED\"}");

    static final class Scenario {
        final RefundDaoImpl refunds = new RefundDaoImpl();
        final RefundService service;

        Scenario(int days) {
            OrderDao orders = new OrderDaoImpl(List.of(new OrderPO(ORDER, READER, SIGNED)));
            service = new RefundServiceImpl(orders, refunds, new RefundPolicy(days));
        }

        HttpResponse submit(String readerId, Instant now) {
            Clock clock = Clock.fixed(now, ZoneOffset.ofHours(8));
            return new RefundController(service, readerId, clock).submit(ORDER);
        }

        void expectOne(Instant createdAt) {
            check(refunds.rows.size() == 1);
            check(new RefundRequestPO("R-2031", ORDER, createdAt, "PENDING_REVIEW")
                .equals(refunds.rows.get(ORDER)));
        }
    }

    static void check(boolean ok) {
        if (!ok) throw new AssertionError("响应或申请记录与预期不符");
    }

    static void testSingle(int days, String readerId, Instant now, HttpResponse expected) {
        Scenario scenario = new Scenario(days);
        check(scenario.submit(readerId, now).equals(expected));
        if (expected.status() == 201) scenario.expectOne(now);
        else check(scenario.refunds.rows.isEmpty());
    }

    static void testConcurrent(Instant now) throws Exception {
        Scenario scenario = new Scenario(7);
        var pool = Executors.newFixedThreadPool(2);
        var start = new CyclicBarrier(2);
        try {
            var phone = pool.submit(() -> { start.await(); return scenario.submit(READER, now); });
            var web = pool.submit(() -> { start.await(); return scenario.submit(READER, now); });
            var results = List.of(phone.get(), web.get());
            check(results.contains(CREATED) && results.contains(DUPLICATE));
            scenario.expectOne(now);
        } finally {
            pool.shutdownNow();
        }
    }

    public static void main(String[] args) throws Exception {
        Instant dec3 = SIGNED.plus(Duration.ofDays(2));
        Instant deadline = SIGNED.plus(Duration.ofDays(7));
        Instant dec11 = SIGNED.plus(Duration.ofDays(10));

        testSingle(7, READER, dec3, CREATED);                   // 1. 正常申请
        testSingle(7, "U-18", dec3, UNAVAILABLE);              // 2. 他人订单
        testSingle(7, READER, deadline, CREATED);               // 3. 刚好满 7 天
        testSingle(7, READER, deadline.plusSeconds(1), EXPIRED); // 4. 超期 1 秒

        Scenario retry = new Scenario(7);                       // 5. 手机发起，网页重试
        check(retry.submit(READER, dec3).equals(CREATED));
        check(retry.submit(READER, dec3.plusSeconds(1)).equals(DUPLICATE));
        retry.expectOne(dec3);

        testConcurrent(dec3);                                  // 6. 两端同时提交
        testSingle(7, READER, dec11, EXPIRED);                  // 7. 更换期限策略
        testSingle(14, READER, dec11, CREATED);
        System.out.println("7 个场景全部通过。两端同时提交时仅创建一份申请 R-2031。");
    }
}
