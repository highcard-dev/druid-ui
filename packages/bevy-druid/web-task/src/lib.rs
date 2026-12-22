//! Single-threaded component executor driven by Druid frame callbacks.
use async_executor::{LocalExecutor, Task};
thread_local! { static LOCAL: LocalExecutor<'static> = const { LocalExecutor::new() }; }
pub fn spawn_local<T: 'static>(f: impl Future<Output = T> + 'static) -> Task<T> {
    LOCAL.with(|executor| executor.spawn(f))
}
pub fn tick() {
    LOCAL.with(|executor| {
        for _ in 0..256 {
            if !executor.try_tick() {
                break;
            }
        }
    })
}
